package clients

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"time"
)

var (
	// ErrSSRFBlocked indicates that an external HTTP request targeted a disallowed host, scheme, or IP range.
	ErrSSRFBlocked = errors.New("external URL blocked by SSRF policy")
	// ErrResponseTooLarge indicates an external response body exceeded the configured read ceiling.
	ErrResponseTooLarge = errors.New("external response exceeds maximum allowed size")
)

var (
	cgnatPrefix    = netip.MustParsePrefix("100.64.0.0/10")
	ietfProtoPref  = netip.MustParsePrefix("192.0.0.0/24")
	benchmarkPref  = netip.MustParsePrefix("198.18.0.0/15")
	docV6Pref      = netip.MustParsePrefix("2001:db8::/32")
	blockedTLDList = []string{".localhost", ".local", ".internal", ".localdomain", ".arpa"}
)

// ValidateExternalURL verifies that rawURL is an HTTP(S) URL whose literal host
// does not name loopback, link-local, metadata, or private destinations.
func ValidateExternalURL(rawURL string) (*url.URL, error) {
	trimmed := strings.TrimSpace(rawURL)
	if trimmed == "" {
		return nil, fmt.Errorf("%w: empty URL", ErrSSRFBlocked)
	}
	parsed, err := url.Parse(trimmed)
	if err != nil {
		return nil, fmt.Errorf("%w: invalid URL: %v", ErrSSRFBlocked, err)
	}
	scheme := strings.ToLower(parsed.Scheme)
	if scheme != "http" && scheme != "https" {
		return nil, fmt.Errorf("%w: disallowed scheme %q", ErrSSRFBlocked, parsed.Scheme)
	}
	if parsed.User != nil {
		return nil, fmt.Errorf("%w: userinfo in URL is not allowed", ErrSSRFBlocked)
	}
	hostname := strings.TrimSuffix(strings.ToLower(strings.TrimSpace(parsed.Hostname())), ".")
	if hostname == "" {
		return nil, fmt.Errorf("%w: missing host", ErrSSRFBlocked)
	}
	if hostname == "localhost" {
		return nil, fmt.Errorf("%w: disallowed host %q", ErrSSRFBlocked, hostname)
	}
	for _, suffix := range blockedTLDList {
		if strings.HasSuffix(hostname, suffix) {
			return nil, fmt.Errorf("%w: disallowed host %q", ErrSSRFBlocked, hostname)
		}
	}
	if ip, err := netip.ParseAddr(hostname); err == nil {
		if isBlockedIP(ip) {
			return nil, fmt.Errorf("%w: disallowed IP %s", ErrSSRFBlocked, ip.String())
		}
	}
	return parsed, nil
}

func isBlockedIP(ip netip.Addr) bool {
	ip = ip.Unmap()
	if !ip.IsValid() {
		return true
	}
	if ip.IsLoopback() ||
		ip.IsPrivate() ||
		ip.IsLinkLocalUnicast() ||
		ip.IsLinkLocalMulticast() ||
		ip.IsMulticast() ||
		ip.IsUnspecified() ||
		ip.IsInterfaceLocalMulticast() {
		return true
	}
	return cgnatPrefix.Contains(ip) ||
		ietfProtoPref.Contains(ip) ||
		benchmarkPref.Contains(ip) ||
		docV6Pref.Contains(ip)
}

// NewSafeHTTPClient returns an *http.Client that blocks private, loopback,
// link-local, metadata, and DNS-rebound targets both at dial time and across redirects.
func NewSafeHTTPClient(timeout time.Duration) *http.Client {
	if timeout <= 0 {
		timeout = 30 * time.Second
	}
	dialer := &net.Dialer{
		Timeout:   10 * time.Second,
		KeepAlive: 30 * time.Second,
	}
	transport := &http.Transport{
		Proxy:                 nil,
		DialContext:           safeDialContext(dialer, net.DefaultResolver),
		TLSHandshakeTimeout:   10 * time.Second,
		ExpectContinueTimeout: 1 * time.Second,
	}
	return &http.Client{
		Timeout:   timeout,
		Transport: transport,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 5 {
				return fmt.Errorf("%w: too many redirects", ErrSSRFBlocked)
			}
			if _, err := ValidateExternalURL(req.URL.String()); err != nil {
				return err
			}
			return nil
		},
	}
}

func safeDialContext(dialer *net.Dialer, resolver *net.Resolver) func(ctx context.Context, network, addr string) (net.Conn, error) {
	return func(ctx context.Context, network, addr string) (net.Conn, error) {
		host, port, err := net.SplitHostPort(addr)
		if err != nil {
			return nil, fmt.Errorf("%w: invalid address %q", ErrSSRFBlocked, addr)
		}
		cleanHost := strings.TrimSuffix(strings.ToLower(strings.TrimSpace(host)), ".")
		if cleanHost == "" || cleanHost == "localhost" {
			return nil, fmt.Errorf("%w: disallowed host %q", ErrSSRFBlocked, host)
		}
		for _, suffix := range blockedTLDList {
			if strings.HasSuffix(cleanHost, suffix) {
				return nil, fmt.Errorf("%w: disallowed host %q", ErrSSRFBlocked, host)
			}
		}

		var addrs []netip.Addr
		if ip, parseErr := netip.ParseAddr(cleanHost); parseErr == nil {
			addrs = []netip.Addr{ip}
		} else {
			resolved, lookupErr := resolver.LookupNetIP(ctx, "ip", cleanHost)
			if lookupErr != nil {
				return nil, lookupErr
			}
			addrs = resolved
		}
		if len(addrs) == 0 {
			return nil, fmt.Errorf("%w: no addresses resolved for %q", ErrSSRFBlocked, host)
		}

		// Fail the entire attempt if any resolved address points into a blocked range
		// to neutralize multi-record DNS rebinding tricks.
		allowed := make([]netip.Addr, 0, len(addrs))
		for _, ip := range addrs {
			if isBlockedIP(ip) {
				return nil, fmt.Errorf("%w: resolved IP %s is disallowed", ErrSSRFBlocked, ip.String())
			}
			allowed = append(allowed, ip.Unmap())
		}

		var lastErr error
		for _, ip := range allowed {
			target := net.JoinHostPort(ip.String(), port)
			conn, dialErr := dialer.DialContext(ctx, network, target)
			if dialErr == nil {
				return conn, nil
			}
			lastErr = dialErr
		}
		if lastErr != nil {
			return nil, lastErr
		}
		return nil, fmt.Errorf("%w: unable to dial %q", ErrSSRFBlocked, host)
	}
}

// ReadBodyLimited reads at most maxBytes from r, returning ErrResponseTooLarge
// if the stream contains more than maxBytes bytes.
func ReadBodyLimited(r io.Reader, maxBytes int64) ([]byte, error) {
	if r == nil {
		return nil, nil
	}
	if maxBytes <= 0 {
		return nil, fmt.Errorf("invalid maxBytes %d", maxBytes)
	}
	data, err := io.ReadAll(io.LimitReader(r, maxBytes+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > maxBytes {
		return nil, fmt.Errorf("%w: exceeded %d bytes", ErrResponseTooLarge, maxBytes)
	}
	return data, nil
}
