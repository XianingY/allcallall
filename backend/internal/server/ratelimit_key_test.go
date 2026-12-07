package server

import (
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"

	"github.com/allcallall/backend/internal/auth"
)

// The reason the key is not the IP for authenticated traffic: mobile carriers
// put thousands of subscribers behind one NAT address, so a per-IP limit
// punishes innocent users for a neighbour's traffic. However, keying on an
// unverified Authorization header lets an unauthenticated attacker bypass the
// limit and spray Redis keys with random Bearer values. These tests pin the
// verified-claims key and verify untrusted headers always fall back to IP.
func TestRateLimitKeySeparatesVerifiedUsersSharingAnAddress(t *testing.T) {
	gin.SetMode(gin.TestMode)

	newCtx := func(claims *auth.Claims, authHeader, ip string) *gin.Context {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		c.Request = httptest.NewRequest("GET", "/api/v1/conversations", nil)
		c.Request.RemoteAddr = ip + ":51000"
		if authHeader != "" {
			c.Request.Header.Set("Authorization", authHeader)
		}
		if claims != nil {
			auth.SetClaimsToContext(c, claims)
		}
		return c
	}

	const sharedIP = "203.0.113.7" // one carrier NAT

	alice := rateLimitKey(newCtx(&auth.Claims{UserID: 101, Email: "alice@example.com"}, "Bearer alice-token", sharedIP))
	bob := rateLimitKey(newCtx(&auth.Claims{UserID: 102, Email: "bob@example.com"}, "Bearer bob-token", sharedIP))
	anonymous := rateLimitKey(newCtx(nil, "", sharedIP))
	spoofed1 := rateLimitKey(newCtx(nil, "Bearer random-attacker-1", sharedIP))
	spoofed2 := rateLimitKey(newCtx(nil, "Bearer random-attacker-2", sharedIP))

	if alice == bob {
		t.Fatalf("two verified users behind %s share a bucket (%s); one can throttle the other", sharedIP, alice)
	}
	if alice == anonymous {
		t.Fatal("an authenticated caller and an anonymous one must not share a bucket")
	}
	if !strings.HasPrefix(alice, "global:user:") {
		t.Errorf("authenticated callers should key on verified user identity, got %q", alice)
	}
	if !strings.HasPrefix(anonymous, "global:ip:") {
		t.Errorf("unauthenticated traffic should fall back to IP, got %q", anonymous)
	}
	if spoofed1 != anonymous || spoofed2 != anonymous {
		t.Fatalf("unverified Authorization headers must fall back to IP bucket (%q), got %q and %q", anonymous, spoofed1, spoofed2)
	}
}

func TestRateLimitKeyIsStablePerUserAcrossNetworks(t *testing.T) {
	gin.SetMode(gin.TestMode)

	keyFor := func(ip string) string {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		c.Request = httptest.NewRequest("GET", "/api/v1/conversations", nil)
		c.Request.RemoteAddr = ip + ":51000"
		auth.SetClaimsToContext(c, &auth.Claims{UserID: 42, Email: "stable@example.com"})
		return rateLimitKey(c)
	}

	onWifi := keyFor("198.51.100.4")
	onCellular := keyFor("203.0.113.9")

	if onWifi != onCellular {
		t.Fatalf("the same user must keep one bucket across networks, got %q and %q", onWifi, onCellular)
	}
}

func TestRateLimitKeyDoesNotLeakCredentialsOrEmail(t *testing.T) {
	gin.SetMode(gin.TestMode)
	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	c.Request = httptest.NewRequest("GET", "/api/v1/conversations", nil)
	c.Request.RemoteAddr = "198.51.100.9:51000"
	c.Request.Header.Set("Authorization", "Bearer super-secret-jwt-value")
	auth.SetClaimsToContext(c, &auth.Claims{Email: "secret-user@example.com"})

	key := rateLimitKey(c)
	if strings.Contains(key, "super-secret-jwt-value") || strings.Contains(key, "secret-user@example.com") {
		t.Fatalf("the rate limit key must not contain credentials or raw PII: %q", key)
	}
}
