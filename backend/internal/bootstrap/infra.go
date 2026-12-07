package bootstrap

import (
	"context"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/redis/go-redis/v9"
	"github.com/rs/zerolog"
	"go.opentelemetry.io/contrib/instrumentation/github.com/gin-gonic/gin/otelgin"
	"gorm.io/gorm"

	"github.com/allcallall/backend/internal/handlers"
	"github.com/allcallall/backend/internal/metrics"
	"github.com/allcallall/backend/internal/server"
)

// newWorkerLifecycle separates background worker cancellation from the HTTP
// signal context so workers stay healthy during readiness drain and HTTP
// shutdown, then exit cleanly before deferred DB/Redis closes run.
func newWorkerLifecycle(rootCtx context.Context, appLogger zerolog.Logger) (context.Context, *sync.WaitGroup, func()) {
	workerCtx, cancelWorkers := context.WithCancel(context.WithoutCancel(rootCtx))
	var workerWG sync.WaitGroup
	var stopOnce sync.Once
	stopWorkers := func() {
		stopOnce.Do(func() {
			cancelWorkers()
			done := make(chan struct{})
			go func() {
				workerWG.Wait()
				close(done)
			}()
			select {
			case <-done:
			case <-time.After(10 * time.Second):
				appLogger.Warn().Msg("timed out waiting for background workers to exit")
			}
		})
	}
	return workerCtx, &workerWG, stopWorkers
}

func newHTTPBaseEngine(appLogger zerolog.Logger, counterStore *metrics.CounterStore) (*gin.Engine, func(*http.Request) bool) {
	mode := os.Getenv("GIN_MODE")
	if mode == "" {
		mode = gin.ReleaseMode
	}
	gin.SetMode(mode)

	engine := server.NewEngine(appLogger, counterStore)
	engine.Use(otelgin.Middleware("allcallall-backend"))
	engine.Use(metrics.PrometheusMiddleware())

	allowedOrigins := server.DefaultCORSOrigins(os.Getenv("CORS_ALLOWED_ORIGINS"))
	wsOriginCheck := server.WSOriginChecker(allowedOrigins)
	engine.Use(server.CORSMiddleware(server.CORSConfig{
		AllowedOrigins: allowedOrigins,
	}))

	engine.GET("/ping", func(ctx *gin.Context) {
		ctx.JSON(http.StatusOK, gin.H{"message": "pong"})
	})
	return engine, wsOriginCheck
}

func buildPresenceAuthorizer(db *gorm.DB) handlers.PresenceAuthorizer {
	return func(ctx context.Context, requesterID uint64, requestedEmails []string) (map[string]bool, error) {
		allowed := make(map[string]bool, len(requestedEmails))
		if len(requestedEmails) == 0 {
			return allowed, nil
		}
		var contactEmails []string
		if err := db.WithContext(ctx).
			Table("contacts").
			Select("LOWER(users.email)").
			Joins("JOIN users ON users.id = contacts.contact_id").
			Where("contacts.owner_id = ? AND LOWER(users.email) IN ?", requesterID, requestedEmails).
			Pluck("LOWER(users.email)", &contactEmails).Error; err != nil {
			return nil, err
		}
		for _, e := range contactEmails {
			allowed[strings.ToLower(e)] = true
		}
		var orgEmails []string
		if err := db.WithContext(ctx).
			Table("organization_members AS m1").
			Select("DISTINCT LOWER(users.email)").
			Joins("JOIN organization_members AS m2 ON m1.organization_id = m2.organization_id").
			Joins("JOIN users ON users.id = m2.user_id").
			Where("m1.user_id = ? AND LOWER(users.email) IN ?", requesterID, requestedEmails).
			Pluck("LOWER(users.email)", &orgEmails).Error; err != nil {
			return nil, err
		}
		for _, e := range orgEmails {
			allowed[strings.ToLower(e)] = true
		}
		return allowed, nil
	}
}

func buildReadinessChecks(db *gorm.DB, redisClient *redis.Client) map[string]server.ReadinessCheck {
	return map[string]server.ReadinessCheck{
		"mysql": func(ctx context.Context) error {
			sqlDB, err := db.DB()
			if err != nil {
				return err
			}
			checkCtx, checkCancel := context.WithTimeout(ctx, 2*time.Second)
			defer checkCancel()
			return sqlDB.PingContext(checkCtx)
		},
		"redis": func(ctx context.Context) error {
			checkCtx, checkCancel := context.WithTimeout(ctx, 2*time.Second)
			defer checkCancel()
			return redisClient.Ping(checkCtx).Err()
		},
	}
}
