package bootstrap

import (
	"context"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/redis/go-redis/v9"
	"github.com/rs/zerolog"

	"github.com/allcallall/backend/internal/agent"
	"github.com/allcallall/backend/internal/auth"
	"github.com/allcallall/backend/internal/collaboration"
	"github.com/allcallall/backend/internal/commerce"
	"github.com/allcallall/backend/internal/config"
	"github.com/allcallall/backend/internal/events"
	"github.com/allcallall/backend/internal/handlers"
	"github.com/allcallall/backend/internal/infra/connectionregistry"
	appruntime "github.com/allcallall/backend/internal/runtime"
	"github.com/allcallall/backend/internal/signaling"
	"github.com/allcallall/backend/internal/translation"
	"github.com/allcallall/backend/internal/translation/providers"
	"github.com/allcallall/backend/internal/user"
)

func buildTranslationWSHandler(
	cfg *config.Config,
	appLogger zerolog.Logger,
	commerceSvc *commerce.Service,
	userSvc *user.Service,
	signalingHub *signaling.Hub,
	wsOriginCheck func(*http.Request) bool,
) *handlers.TranslationWSHandler {
	if !cfg.Translation.Enabled {
		return nil
	}
	var translationProvider translation.Provider
	switch strings.ToLower(cfg.Translation.Provider) {
	case "volc_ast", "volc", "volcengine":
		translationProvider = providers.NewVolcASTProvider(appLogger, cfg.Translation.VolcAST)
	default:
		appLogger.Warn().
			Str("provider", cfg.Translation.Provider).
			Msg("unknown translation provider, translation websocket disabled")
		return nil
	}
	translationSvc := translation.NewService(appLogger, translationProvider, cfg.Translation.MaxSessionsPerUser, translation.Dependencies{
		Commerce: commerceSvc,
		Users:    userSvc,
	})
	handler := handlers.NewTranslationWSHandler(appLogger, translationSvc, signalingHub, wsOriginCheck)
	appLogger.Info().
		Str("provider", translationProvider.Name()).
		Int("chunk_ms", cfg.Translation.ChunkMS).
		Msg("translation websocket handler enabled")
	return handler
}

func startConnectionGateway(
	rootCtx context.Context,
	workerCtx context.Context,
	workerWG *sync.WaitGroup,
	cfg config.ConnectionGatewayConfig,
	redisClient *redis.Client,
	appLogger zerolog.Logger,
) {
	if !cfg.Enabled {
		return
	}
	registry := connectionregistry.NewRedisRegistry(redisClient)
	gateway := connectionregistry.New(cfg, registry).WithLogger(appLogger)
	if err := gateway.Register(rootCtx, cfg.AdvertiseAddr); err != nil {
		appLogger.Error().Err(err).Msg("connection gateway self-register failed")
	}
	workerWG.Add(1)
	go func() {
		defer workerWG.Done()
		gateway.Start(workerCtx)
	}()
	workerWG.Add(1)
	go func() {
		defer workerWG.Done()
		<-workerCtx.Done()
		deregCtx, deregCancel := context.WithTimeout(context.WithoutCancel(workerCtx), 3*time.Second)
		defer deregCancel()
		if derr := gateway.Deregister(deregCtx); derr != nil {
			appLogger.Warn().Err(derr).Msg("connection gateway deregister failed")
		}
	}()
	appLogger.Info().Str("self_id", gateway.SelfID()).Msg("connection gateway enabled")
}

func startEmbeddedWorkers(
	workerCtx context.Context,
	appLogger zerolog.Logger,
	outboxProcessor *events.Processor,
	collaborationSvc *collaboration.Service,
	refreshSessionSvc *auth.RefreshSessionService,
	agentSvc *agent.Service,
	mcpRuntime appruntime.MCPPlatformRuntime,
	settlementKafkaEnabled bool,
) {
	if !appruntime.EmbeddedWorkersEnabledFromEnv() {
		appLogger.Info().Msg("embedded workers disabled; expecting standalone workers")
		return
	}
	outboxEvents := []string{
		appruntime.EventAgentRunRequested,
		appruntime.EventWorkflowRequested,
		appruntime.EventAgentApprovedWrite,
		appruntime.EventWorkflowApprovedWrite,
		appruntime.EventMCPExecutionTerminal,
		appruntime.EventAgentRunCompleted,
		appruntime.EventMessageCreated,
		appruntime.EventSearchMessageIndex,
		appruntime.EventRAGSourceIngest,
		appruntime.EventRAGChunkIndex,
		appruntime.EventRecordingTranscriptionRequested,
		appruntime.EventTranscriptSegmentEdited,
	}
	if settlementKafkaEnabled {
		outboxEvents = append(outboxEvents, appruntime.EventSettlementRoomEnd)
	}
	appruntime.ConfigureEmbeddedAgentOutboxProcessorFromEnv(outboxProcessor, "api-embedded-outbox", outboxEvents...)
	appruntime.StartCleanupWorker(workerCtx, appLogger, collaborationSvc, refreshSessionSvc)
	appruntime.StartAgentRecoveryWorker(workerCtx, appLogger, agentSvc)
	if mcpRuntime.Enabled {
		appruntime.StartMCPReconciliationWorker(workerCtx, appLogger, mcpRuntime.Service)
	}
	appruntime.StartOutboxWorker(workerCtx, appLogger, outboxProcessor)
}
