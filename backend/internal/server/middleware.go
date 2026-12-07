package server

import (
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/rs/zerolog"

	"github.com/allcallall/backend/internal/metrics"
	"github.com/allcallall/backend/internal/trace"
)

const (
	requestIDHeader          = "X-Request-ID"
	trustedProxiesContextKey = "server.trusted_proxy_nets"
)

// TrustedProxiesFromEnv returns the list of proxy IPs/CIDRs whose forwarded
// headers (X-Forwarded-For, X-Forwarded-Proto) are trusted.
//
// Defaults to loopback (127.0.0.1, ::1) so a local/sidecar reverse proxy works
// out of the box without trusting arbitrary internet peers. Set
// TRUSTED_PROXIES=none to trust no proxies, or a comma-separated list of
// IP/CIDR entries (e.g. "127.0.0.1,10.0.0.0/8") for cluster ingress networks.
func TrustedProxiesFromEnv() []string {
	raw := strings.TrimSpace(os.Getenv("TRUSTED_PROXIES"))
	if raw == "" {
		return []string{"127.0.0.1", "::1"}
	}
	switch strings.ToLower(raw) {
	case "none", "off", "false":
		return nil
	}
	return splitCSV(raw)
}

func parseTrustedProxyNets(entries []string) []*net.IPNet {
	if len(entries) == 0 {
		return nil
	}
	nets := make([]*net.IPNet, 0, len(entries))
	for _, entry := range entries {
		entry = strings.TrimSpace(entry)
		if entry == "" {
			continue
		}
		if strings.Contains(entry, "/") {
			if _, ipNet, err := net.ParseCIDR(entry); err == nil {
				nets = append(nets, ipNet)
			}
			continue
		}
		if ip := net.ParseIP(entry); ip != nil {
			if ipv4 := ip.To4(); ipv4 != nil {
				nets = append(nets, &net.IPNet{IP: ipv4, Mask: net.CIDRMask(32, 32)})
			} else {
				nets = append(nets, &net.IPNet{IP: ip, Mask: net.CIDRMask(128, 128)})
			}
		}
	}
	return nets
}

func trustedProxyContextMiddleware(trusted []*net.IPNet) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Set(trustedProxiesContextKey, trusted)
		c.Next()
	}
}

func isTrustedProxyPeer(c *gin.Context) bool {
	if c == nil || c.Request == nil {
		return false
	}
	var trusted []*net.IPNet
	if raw, ok := c.Get(trustedProxiesContextKey); ok {
		trusted, _ = raw.([]*net.IPNet)
	} else {
		trusted = parseTrustedProxyNets(TrustedProxiesFromEnv())
	}
	if len(trusted) == 0 {
		return false
	}
	host := strings.TrimSpace(c.Request.RemoteAddr)
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	ip := net.ParseIP(host)
	if ip == nil {
		return false
	}
	for _, ipNet := range trusted {
		if ipNet.Contains(ip) {
			return true
		}
	}
	return false
}

func isHTTPSRequest(c *gin.Context) bool {
	if c == nil || c.Request == nil {
		return false
	}
	if c.Request.TLS != nil {
		return true
	}
	if !isTrustedProxyPeer(c) {
		return false
	}
	return strings.EqualFold(strings.TrimSpace(c.GetHeader("X-Forwarded-Proto")), "https")
}

// maskLoggedIP redacts the host portion of an address before it is logged.
//
// A full IP is personal data (GDPR and PIPL both treat it as such), and logs
// are usually the widest-retained, least-controlled store in a system. Keeping
// the network is enough to debug routing and spot abuse patterns; the host is
// what identifies a person.
//
// Set LOG_FULL_IP=true when an incident genuinely needs host-level detail -
// temporarily, not as the default.
func maskLoggedIP(value string) string {
	if strings.TrimSpace(value) == "" {
		return ""
	}
	if os.Getenv("LOG_FULL_IP") == "true" {
		return value
	}

	ip := net.ParseIP(value)
	if ip == nil {
		// Not a parseable address (a proxy may have sent something odd).
		// Return a marker rather than the raw value: the whole point is not to
		// log something we cannot reason about.
		return "invalid"
	}

	if ipv4 := ip.To4(); ipv4 != nil {
		// 203.0.113.45 -> 203.0.113.0/24
		return (&net.IPNet{IP: ipv4.Mask(net.CIDRMask(24, 32)), Mask: net.CIDRMask(24, 32)}).String()
	}
	// Keep the routing prefix, drop the interface identifier.
	return (&net.IPNet{IP: ip.Mask(net.CIDRMask(48, 128)), Mask: net.CIDRMask(48, 128)}).String()
}

// RequireTLS 返回一个强制使用 HTTPS 的中间件（当 enabled 为 true 时）。
// 判定顺序：请求直接携带 TLS 状态（c.Request.TLS != nil）视为安全；
// 仅当对端 IP 位于 TRUSTED_PROXIES 白名单内时，才信任 X-Forwarded-Proto: https。
// 两者皆不满足时返回 403，防止未受信任客户端伪造代理头绕过明文拦截。
// 关闭（enabled=false）时本中间件为空操作，保持向后兼容。
// RequireTLS rejects non-HTTPS requests with 403 when enabled.
func RequireTLS(enabled bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		if !enabled {
			c.Next()
			return
		}
		if isHTTPSRequest(c) {
			c.Next()
			return
		}
		c.AbortWithStatusJSON(http.StatusForbidden, gin.H{
			"error":   "HTTPS_REQUIRED",
			"message": "this endpoint requires a TLS (https) connection",
		})
	}
}

type CORSConfig struct {
	AllowedOrigins []string
}

func DefaultCORSOrigins(value string) []string {
	if strings.TrimSpace(value) != "" {
		return splitCSV(value)
	}
	return []string{
		"http://localhost:8081",
		"http://127.0.0.1:8081",
		"http://localhost:19006",
		"http://127.0.0.1:19006",
		"http://localhost:3000",
		"http://127.0.0.1:3000",
	}
}

// WSOriginChecker returns a gorilla/websocket CheckOrigin function backed by
// the same origin allowlist semantics as CORSMiddleware: requests without an
// Origin header (native mobile, desktop, and CLI clients) are allowed, while
// browsers must present an explicitly allowlisted Origin. Passing a nil or
// empty allowlist rejects every browser Origin.
func WSOriginChecker(allowed []string) func(*http.Request) bool {
	set := make(map[string]struct{}, len(allowed))
	for _, origin := range allowed {
		origin = strings.TrimRight(strings.TrimSpace(origin), "/")
		if origin != "" {
			set[origin] = struct{}{}
		}
	}
	return func(r *http.Request) bool {
		origin := strings.TrimSpace(r.Header.Get("Origin"))
		if origin == "" {
			return true
		}
		_, ok := set[strings.TrimRight(origin, "/")]
		return ok
	}
}

func CORSMiddleware(cfg CORSConfig) gin.HandlerFunc {
	allowed := make(map[string]struct{}, len(cfg.AllowedOrigins))
	for _, origin := range cfg.AllowedOrigins {
		origin = strings.TrimRight(strings.TrimSpace(origin), "/")
		if origin != "" {
			allowed[origin] = struct{}{}
		}
	}
	return func(c *gin.Context) {
		origin := strings.TrimRight(strings.TrimSpace(c.GetHeader("Origin")), "/")
		if origin == "" {
			c.Next()
			return
		}
		if _, ok := allowed[origin]; !ok {
			if c.Request.Method == http.MethodOptions {
				c.AbortWithStatus(http.StatusForbidden)
				return
			}
			c.Next()
			return
		}
		headers := c.Writer.Header()
		headers.Set("Access-Control-Allow-Origin", origin)
		headers.Set("Access-Control-Allow-Credentials", "true")
		headers.Set("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS")
		headers.Set("Access-Control-Allow-Headers", "Authorization,Content-Type,Accept,X-Organization-ID,X-Request-ID,X-Support-Token")
		headers.Set("Access-Control-Expose-Headers", "X-Request-ID,Location")
		if c.Request.Method == http.MethodOptions {
			c.AbortWithStatus(http.StatusNoContent)
			return
		}
		c.Next()
	}
}

func SecurityHeadersMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		headers := c.Writer.Header()
		headers.Set("Content-Security-Policy", "default-src 'self'; connect-src 'self' https: wss:; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'")
		headers.Set("X-Content-Type-Options", "nosniff")
		headers.Set("Referrer-Policy", "strict-origin-when-cross-origin")
		headers.Set("X-Frame-Options", "DENY")
		// API 本身不需要摄像头/麦克风，但 Web 端会议在 API 同源页面内
		// 使用 WebRTC；keep camera/microphone 自域可用，其余能力默认全关。
		headers.Set("Permissions-Policy", "camera=(self), microphone=(self), display-capture=(self), geolocation=(), payment=(), usb=()")
		if isHTTPSRequest(c) {
			headers.Set("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
		}
		c.Next()
	}
}

func requestLogger(log zerolog.Logger, counters *metrics.CounterStore) gin.HandlerFunc {
	return func(c *gin.Context) {
		requestID := trace.EnsureRequestID(c.GetHeader(requestIDHeader))
		c.Set(requestIDHeader, requestID)
		c.Writer.Header().Set(requestIDHeader, requestID)
		c.Request = c.Request.WithContext(trace.WithRequestID(c.Request.Context(), requestID))

		start := time.Now()
		path := c.Request.URL.Path
		c.Next()

		duration := time.Since(start)
		if counters != nil {
			counters.Inc("http_requests_total")
			if c.Writer.Status() >= http.StatusInternalServerError {
				counters.Inc("http_requests_5xx_total")
			}
		}

		log.Info().
			Str("request_id", requestID).
			Str("method", c.Request.Method).
			Str("path", path).
			Int("status", c.Writer.Status()).
			Str("client_ip", maskLoggedIP(c.ClientIP())).
			Dur("duration", duration).
			Msg("http_request_completed")
	}
}

// ForceHTTPSRedirect 返回一个 301 重定向中间件：对明文 HTTP 请求（且非本地健康检查）
// 统一跳转到等效的 https 地址。与 RequireTLS（对 API 返回 403）互补——
// 前者用于 Web 用户无感升级到 HTTPS，后者用于阻止明文 API 调用泄露令牌。
// 仅在受信任代理链路下采信 X-Forwarded-Proto: https，重定向目标始终使用
// c.Request.Host（不采信可伪造的 X-Forwarded-Host，避免开放重定向）。
// ForceHTTPSRedirect redirects plaintext HTTP traffic to HTTPS (301).
func ForceHTTPSRedirect() gin.HandlerFunc {
	return func(c *gin.Context) {
		if isHTTPSRequest(c) {
			c.Next()
			return
		}
		if isHealthOrMetricsPath(c.Request.URL.Path) {
			c.Next()
			return
		}
		host := strings.TrimSpace(c.Request.Host)
		if host == "" || strings.ContainsAny(host, "/\\@\r\n") {
			c.AbortWithStatusJSON(http.StatusBadRequest, gin.H{"error": "invalid host header"})
			return
		}
		target := &url.URL{
			Scheme:   "https",
			Host:     host,
			Path:     c.Request.URL.Path,
			RawQuery: c.Request.URL.RawQuery,
		}
		c.Redirect(http.StatusMovedPermanently, target.String())
		c.Abort()
	}
}

func splitCSV(value string) []string {
	parts := strings.Split(value, ",")
	result := make([]string, 0, len(parts))
	for _, part := range parts {
		part = strings.TrimSpace(part)
		if part != "" {
			result = append(result, part)
		}
	}
	return result
}
