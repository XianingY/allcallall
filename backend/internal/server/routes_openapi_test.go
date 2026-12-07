package server

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"gopkg.in/yaml.v3"

	"github.com/allcallall/backend/internal/handlers"
	"github.com/allcallall/backend/internal/metrics"
)

var ginParamPattern = regexp.MustCompile(`:[^/]+`)
var openAPIParamPattern = regexp.MustCompile(`\{[^/]+\}`)

type openAPISpec struct {
	Paths map[string]map[string]any `yaml:"paths"`
}

func normalizeRouteTemplate(raw string) string {
	cleaned := strings.TrimPrefix(raw, "/api/v1")
	if cleaned == "" {
		cleaned = "/"
	}
	cleaned = ginParamPattern.ReplaceAllString(cleaned, "{param}")
	cleaned = openAPIParamPattern.ReplaceAllString(cleaned, "{param}")
	return cleaned
}

// TestRegisteredRoutesMatchOpenAPI ensures every public/protected HTTP REST
// route registered on the Gin engine is documented in docs/api/openapi.yaml
// (and conversely flags stale OpenAPI entries that no longer exist in Go),
// except for explicitly exempted non-REST / internal / probe / document paths.
func TestRegisteredRoutesMatchOpenAPI(t *testing.T) {
	gin.SetMode(gin.TestMode)
	engine := gin.New()
	noopMW := func(c *gin.Context) { c.Next() }

	RegisterRoutes(engine, RouteDependencies{
		AuthHandler:        &handlers.AuthHandler{},
		AppVersion:         &handlers.AppVersionHandler{},
		EmailHandler:       &handlers.EmailHandler{},
		UserHandler:        &handlers.UserHandler{},
		Push:               &handlers.PushHandler{},
		Commercial:         &handlers.CommercialHandler{},
		Collaboration:      &handlers.CollaborationHandler{},
		Agent:              &handlers.AgentHandler{},
		Knowledge:          &handlers.KnowledgeHandler{},
		Invitations:        &handlers.InvitationHandler{},
		SignalingHandler:   &handlers.SignalingHandler{},
		SignalingPoll:      &handlers.SignalingPollHandler{},
		WebRTCHandler:      &handlers.WebRTCHandler{},
		TranslationWS:      &handlers.TranslationWSHandler{},
		Realtime:           &handlers.RealtimeHandler{},
		TaskScheduler:      &handlers.TaskSchedulerHandler{},
		OrgBilling:         &handlers.OrgBillingHandler{},
		Chat:               &handlers.ChatHandler{},
		AuthMiddleware:     noopMW,
		ChatRealtimeAuth:   noopMW,
		SignalRealtimeAuth: noopMW,
		RoomRealtimeAuth:   noopMW,
		Metrics:            metrics.NewCounterStore(),
	})

	specPath := filepath.Join("..", "..", "..", "docs", "api", "openapi.yaml")
	raw, err := os.ReadFile(specPath)
	if err != nil {
		t.Fatalf("read %s: %v", specPath, err)
	}
	var spec openAPISpec
	if err := yaml.Unmarshal(raw, &spec); err != nil {
		t.Fatalf("parse %s: %v", specPath, err)
	}

	openAPIOps := make(map[string]string)
	for path, methods := range spec.Paths {
		normPath := normalizeRouteTemplate(path)
		for method := range methods {
			upper := strings.ToUpper(method)
			switch upper {
			case "GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS":
				openAPIOps[upper+" "+normPath] = upper + " " + path
			}
		}
	}

	// Narrow allowlist for routes that intentionally live outside the public REST
	// OpenAPI contract: probes/metrics, WebSocket upgrade endpoints, HTML legal/invite
	// landing pages, and operator-only /internal/support/* endpoints.
	isExempt := func(method, fullPath string) bool {
		if !strings.HasPrefix(fullPath, "/api/v1/") {
			// HTML document routes (e.g. /privacy, /terms, /invite/:code)
			return true
		}
		rel := strings.TrimPrefix(fullPath, "/api/v1")
		switch rel {
		case "/health", "/ready", "/metrics", "/status",
			"/ws", "/chat/ws", "/rooms/ws", "/translation/ws":
			return true
		}
		return strings.HasPrefix(rel, "/internal/")
	}

	registeredOps := make(map[string]string)
	var missingFromOpenAPI []string
	for _, route := range engine.Routes() {
		if isExempt(route.Method, route.Path) {
			continue
		}
		key := route.Method + " " + normalizeRouteTemplate(route.Path)
		registeredOps[key] = route.Method + " " + route.Path
		if _, ok := openAPIOps[key]; !ok {
			missingFromOpenAPI = append(missingFromOpenAPI, fmt.Sprintf("%s %s", route.Method, strings.TrimPrefix(route.Path, "/api/v1")))
		}
	}

	var staleInOpenAPI []string
	for key, orig := range openAPIOps {
		if _, ok := registeredOps[key]; !ok {
			staleInOpenAPI = append(staleInOpenAPI, orig)
		}
	}

	sort.Strings(missingFromOpenAPI)
	sort.Strings(staleInOpenAPI)

	if len(missingFromOpenAPI) > 0 {
		t.Errorf("registered REST routes missing from docs/api/openapi.yaml (%d):\n  %s",
			len(missingFromOpenAPI), strings.Join(missingFromOpenAPI, "\n  "))
	}
	if len(staleInOpenAPI) > 0 {
		t.Errorf("docs/api/openapi.yaml routes not registered in backend (%d):\n  %s",
			len(staleInOpenAPI), strings.Join(staleInOpenAPI, "\n  "))
	}
}
