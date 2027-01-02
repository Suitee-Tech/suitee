package providers

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"time"
)

// ErrSSRFBlocked reports a rejected outbound URL or resolved IP address.
var ErrSSRFBlocked = errors.New("outbound URL blocked by SSRF policy")

var blockedPrefixes = mustParsePrefixes([]string{
	"0.0.0.0/8",
	"10.0.0.0/8",
	"100.64.0.0/10",
	"127.0.0.0/8",
	"169.254.0.0/16",
	"172.16.0.0/12",
	"192.0.0.0/24",
	"192.168.0.0/16",
	"198.18.0.0/15",
	"224.0.0.0/4",
	"240.0.0.0/4",
	"::/128",
	"::1/128",
	"64:ff9b::/96",
	"2001::/32",
	"2002::/16",
	"fc00::/7",
	"fe80::/10",
	"ff00::/8",
})

func mustParsePrefixes(raw []string) []netip.Prefix {
	out := make([]netip.Prefix, 0, len(raw))
	for _, p := range raw {
		out = append(out, netip.MustParsePrefix(p))
	}
	return out
}

// IsBlockedIP returns true if addr (unmapped from IPv4-mapped IPv6 such as
// ::ffff:169.254.169.254) falls inside any loopback, private, link-local,
// CGNAT, multicast, unspecified, or reserved range.
func IsBlockedIP(addr netip.Addr) bool {
	if !addr.IsValid() {
		return true
	}
	addr = addr.Unmap()
	if addr.IsLoopback() || addr.IsPrivate() || addr.IsLinkLocalUnicast() ||
		addr.IsLinkLocalMulticast() || addr.IsMulticast() || addr.IsUnspecified() {
		return true
	}
	for _, p := range blockedPrefixes {
		if p.Contains(addr) {
			return true
		}
	}
	return false
}

// ValidateOutboundURL verifies URL syntax, scheme, userinfo, fragment, and port.
// When release is true, only https:// (port empty or 443) is allowed.
func ValidateOutboundURL(rawURL string, release bool) (*url.URL, error) {
	rawURL = strings.TrimSpace(rawURL)
	if rawURL == "" {
		return nil, fmt.Errorf("%w: empty url", ErrSSRFBlocked)
	}
	if strings.ContainsAny(rawURL, "\r\n\t\x00") {
		return nil, fmt.Errorf("%w: control characters not allowed", ErrSSRFBlocked)
	}
	u, err := url.Parse(rawURL)
	if err != nil || u.Host == "" {
		return nil, fmt.Errorf("%w: malformed url", ErrSSRFBlocked)
	}
	if u.User != nil {
		return nil, fmt.Errorf("%w: userinfo not allowed", ErrSSRFBlocked)
	}
	if u.Fragment != "" {
		return nil, fmt.Errorf("%w: fragment not allowed", ErrSSRFBlocked)
	}
	scheme := strings.ToLower(u.Scheme)
	if release {
		if scheme != "https" {
			return nil, fmt.Errorf("%w: https required in release environments", ErrSSRFBlocked)
		}
		if port := u.Port(); port != "" && port != "443" {
			return nil, fmt.Errorf("%w: non-standard port %q blocked in release", ErrSSRFBlocked, port)
		}
	} else if scheme != "https" && scheme != "http" {
		return nil, fmt.Errorf("%w: unsupported scheme %q", ErrSSRFBlocked, u.Scheme)
	}

	host := strings.ToLower(strings.TrimSuffix(u.Hostname(), "."))
	if host == "" {
		return nil, fmt.Errorf("%w: empty host", ErrSSRFBlocked)
	}
	if release && (host == "localhost" || strings.HasSuffix(host, ".localhost") || strings.HasSuffix(host, ".local") || strings.HasSuffix(host, ".internal")) {
		return nil, fmt.Errorf("%w: internal hostname %q blocked", ErrSSRFBlocked, host)
	}
	if addr, err := netip.ParseAddr(host); err == nil {
		if release && IsBlockedIP(addr) {
			return nil, fmt.Errorf("%w: blocked ip literal %s", ErrSSRFBlocked, addr.Unmap())
		}
	}
	return u, nil
}

// ValidatePublicWebhookBaseURL strictly validates PUBLIC_GATEWAY_URL /
// PAYMENT_WEBHOOK_PUBLIC_BASE_URL (mirroring PUBLIC_FRONTEND_URL rules in router.go).
func ValidatePublicWebhookBaseURL(raw string, release bool) (string, error) {
	u, err := ValidateOutboundURL(raw, release)
	if err != nil {
		return "", err
	}
	if u.RawQuery != "" {
		return "", fmt.Errorf("%w: webhook base url must not have query string", ErrSSRFBlocked)
	}
	cleanPath := strings.TrimRight(u.Path, "/")
	if cleanPath != "" {
		return "", fmt.Errorf("%w: webhook base url must not include path %q", ErrSSRFBlocked, cleanPath)
	}
	return strings.TrimRight(u.Scheme+"://"+u.Host, "/"), nil
}

// IPResolver abstracts DNS lookup so unit tests can simulate DNS rebinding.
type IPResolver interface {
	LookupNetIP(ctx context.Context, network, host string) ([]netip.Addr, error)
}

// NewSSRFProtectedHTTPClient builds an HTTP client that:
//   - Resolves DNS once inside DialContext, rejects any blocked IP (after Unmap()),
//     and dials directly to the validated IP (preventing DNS rebinding TOCTOU).
//   - Refuses all redirects (http.ErrUseLastResponse) so Authorization/access_token
//     headers never leak to redirect targets.
func NewSSRFProtectedHTTPClient(timeout time.Duration, release bool, resolver IPResolver) *http.Client {
	if timeout <= 0 {
		timeout = 6 * time.Second
	}
	if resolver == nil {
		resolver = net.DefaultResolver
	}
	dialer := &net.Dialer{Timeout: timeout, KeepAlive: 30 * time.Second}
	transport := &http.Transport{
		Proxy: nil,
		DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			host, port, err := net.SplitHostPort(addr)
			if err != nil {
				return nil, fmt.Errorf("%w: invalid address %q", ErrSSRFBlocked, addr)
			}
			host = strings.TrimSuffix(host, ".")
			if literal, parseErr := netip.ParseAddr(host); parseErr == nil {
				if release && IsBlockedIP(literal) {
					return nil, fmt.Errorf("%w: blocked ip %s", ErrSSRFBlocked, literal.Unmap())
				}
				return dialer.DialContext(ctx, network, net.JoinHostPort(literal.Unmap().String(), port))
			}
			ips, err := resolver.LookupNetIP(ctx, "ip", host)
			if err != nil || len(ips) == 0 {
				return nil, fmt.Errorf("%w: dns resolution failed for %q", ErrSSRFBlocked, host)
			}
			for _, ip := range ips {
				if release && IsBlockedIP(ip) {
					return nil, fmt.Errorf("%w: host %q resolved to blocked ip %s", ErrSSRFBlocked, host, ip.Unmap())
				}
			}
			return dialer.DialContext(ctx, network, net.JoinHostPort(ips[0].Unmap().String(), port))
		},
		MaxIdleConns:          50,
		MaxIdleConnsPerHost:   10,
		IdleConnTimeout:       60 * time.Second,
		TLSHandshakeTimeout:   5 * time.Second,
		ResponseHeaderTimeout: timeout,
	}
	return &http.Client{
		Timeout:   timeout,
		Transport: transport,
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
}
