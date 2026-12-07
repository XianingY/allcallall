package knowledge

import (
	"context"
	"net"
	"net/http"
	"testing"
)

func TestSecureRedirectPolicyRejectsPrivateTargets(t *testing.T) {
	request, err := http.NewRequest(http.MethodGet, "http://127.0.0.1/internal", nil)
	if err != nil {
		t.Fatalf("create request: %v", err)
	}
	if err := secureRedirectPolicy(nil)(request, nil); err == nil {
		t.Fatal("expected private redirect target to be rejected")
	}
}

func TestSecureRedirectPolicyPreservesCallerPolicy(t *testing.T) {
	request, err := http.NewRequest(http.MethodGet, "https://93.184.216.34/resource", nil)
	if err != nil {
		t.Fatalf("create request: %v", err)
	}
	called := false
	policy := secureRedirectPolicy(func(*http.Request, []*http.Request) error {
		called = true
		return nil
	})
	if err := policy(request, nil); err != nil {
		t.Fatalf("expected public redirect target to pass: %v", err)
	}
	if !called {
		t.Fatal("expected caller redirect policy to run")
	}
}

func TestIsPrivateIPBlocksSpecialUseRanges(t *testing.T) {
	blocked := []string{
		"0.0.0.0",
		"0.1.2.3",
		"10.0.0.1",
		"100.64.0.1",
		"127.0.0.1",
		"169.254.169.254",
		"172.16.0.1",
		"192.0.2.1",
		"192.168.1.1",
		"198.18.0.1",
		"::1",
		"::ffff:127.0.0.1",
		"::ffff:100.64.0.1",
		"fe80::1",
		"fc00::1",
		"2001:db8::1",
	}
	for _, raw := range blocked {
		ip := net.ParseIP(raw)
		if !isPrivateIP(ip) {
			t.Errorf("expected %s to be blocked as private/special-use", raw)
		}
	}
	if isPrivateIP(net.ParseIP("93.184.216.34")) {
		t.Error("expected public IP 93.184.216.34 to be allowed")
	}
}

func TestSSRFSafeTransportRejectsPrivateDial(t *testing.T) {
	transport := newSSRFSafeTransport(nil)
	for _, target := range []string{"127.0.0.1:80", "100.64.0.1:443", "169.254.169.254:80", "localhost:8080"} {
		conn, err := transport.DialContext(context.Background(), "tcp", target)
		if conn != nil {
			_ = conn.Close()
		}
		if err == nil {
			t.Fatalf("expected SSRF transport to reject %s", target)
		}
	}
}

func TestExtractPDFTextHandlesMalformedPDFWithoutPanic(t *testing.T) {
	if _, err := extractPDFText([]byte("%PDF-1.4\ncorrupted-body")); err == nil {
		t.Fatal("expected malformed PDF to return an error")
	}
}
