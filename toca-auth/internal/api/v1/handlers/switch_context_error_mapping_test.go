package handlers

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"testing"

	supabase "github.com/oginoino/toca-auth/internal/infrastructure/supabase"
	"github.com/oginoino/toca-auth/internal/service"
)

type timeoutNetError struct{}

func (timeoutNetError) Error() string   { return "i/o timeout" }
func (timeoutNetError) Timeout() bool   { return true }
func (timeoutNetError) Temporary() bool { return true }

func TestIsAuthUpstreamUnavailable(t *testing.T) {
	cases := []struct {
		name string
		err  error
		want bool
	}{
		{"nil", nil, false},
		{"context deadline exceeded", fmt.Errorf("update metadata: %w", context.DeadlineExceeded), true},
		{"net timeout", fmt.Errorf("supabase put: %w", timeoutNetError{}), true},
		{"service sentinel", fmt.Errorf("login: %w", service.ErrAuthUpstreamUnavailable), true},
		{"gotrue 504", &supabase.UpstreamStatusError{Operation: "request", StatusCode: http.StatusGatewayTimeout, Body: "timeout"}, true},
		{"gotrue 500", &supabase.UpstreamStatusError{Operation: "request", StatusCode: http.StatusInternalServerError, Body: "db error"}, true},
		{"gotrue 400 invalid grant", &supabase.UpstreamStatusError{Operation: "request", StatusCode: http.StatusBadRequest, Body: "invalid_grant"}, false},
		{"invalid refresh token", errors.New("invalid refresh token"), false},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := isAuthUpstreamUnavailable(tc.err); got != tc.want {
				t.Fatalf("isAuthUpstreamUnavailable(%v) = %v, want %v", tc.err, got, tc.want)
			}
		})
	}
}
