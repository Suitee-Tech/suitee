package providers

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"testing"
	"time"
)

type fakeIPResolver struct {
	ips []netip.Addr
}

func (f fakeIPResolver) LookupNetIP(_ context.Context, _, _ string) ([]netip.Addr, error) {
	return f.ips, nil
}

func TestSSRFBlockedIPsIncludingIPv4MappedIPv6(t *testing.T) {
	blocked := []string{
		"127.0.0.1",
		"169.254.169.254",
		"10.0.0.5",
		"172.16.1.1",
		"192.168.1.10",
		"100.64.0.1",
		"224.0.0.1",
		"::1",
		"::ffff:127.0.0.1",
		"::ffff:169.254.169.254",
		"::ffff:10.0.0.1",
		"fc00::1",
		"fe80::1",
	}
	for _, raw := range blocked {
		if !IsBlockedIP(netip.MustParseAddr(raw)) {
			t.Fatalf("expected %s to be blocked", raw)
		}
	}
	if IsBlockedIP(netip.MustParseAddr("52.67.12.68")) {
		t.Fatalf("public IP 52.67.12.68 must be allowed")
	}
}

func TestSSRFValidateOutboundAndRebindingAndRedirect(t *testing.T) {
	for _, bad := range []string{
		"http://api.asaas.com/v3",
		"https://user:pass@api.asaas.com/v3",
		"https://api.asaas.com:8443/v3",
		"https://localhost/hook",
		"https://169.254.169.254/latest/meta-data",
		"https://[::ffff:169.254.169.254]/latest/meta-data",
	} {
		if _, err := ValidateOutboundURL(bad, true); !errors.Is(err, ErrSSRFBlocked) {
			t.Fatalf("ValidateOutboundURL(%q) = %v, want ErrSSRFBlocked", bad, err)
		}
	}

	if _, err := ValidatePublicWebhookBaseURL("https://api.suitee.com.br/api/v1", true); !errors.Is(err, ErrSSRFBlocked) {
		t.Fatalf("expected webhook base url with /api/v1 path to be rejected")
	}
	if got, err := ValidatePublicWebhookBaseURL("https://api.suitee.com.br/", true); err != nil || got != "https://api.suitee.com.br" {
		t.Fatalf("ValidatePublicWebhookBaseURL = (%q, %v)", got, err)
	}

	// DNS rebinding simulation: hostname resolves to loopback/metadata IP.
	rebindClient := NewSSRFProtectedHTTPClient(2*time.Second, true, fakeIPResolver{
		ips: []netip.Addr{netip.MustParseAddr("::ffff:169.254.169.254")},
	})
	if _, err := rebindClient.Get("https://evil.example.com/hook"); !errors.Is(err, ErrSSRFBlocked) {
		t.Fatalf("expected DNS rebinding to fail with ErrSSRFBlocked, got %v", err)
	}

	// Redirect refusal check (dev mode so httptest localhost allowed).
	targetHit := false
	target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		targetHit = true
		w.WriteHeader(http.StatusOK)
	}))
	defer target.Close()
	redir := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, target.URL, http.StatusFound)
	}))
	defer redir.Close()

	devClient := NewSSRFProtectedHTTPClient(2*time.Second, false, nil)
	resp, err := devClient.Get(redir.URL)
	if err != nil {
		t.Fatalf("unexpected error on redirect refusal: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusFound || targetHit {
		t.Fatalf("expected redirect NOT to be followed; status=%d targetHit=%v", resp.StatusCode, targetHit)
	}
}
