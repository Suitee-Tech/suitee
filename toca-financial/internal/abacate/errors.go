package abacate

import (
	"errors"
	"fmt"
	"strings"
)

// Typed errors so callers can branch on cause (e.g. retry on ErrRateLimited).
var (
	ErrRateLimited = errors.New("abacate: rate limited")
	ErrNotFound    = errors.New("abacate: resource not found")
	ErrAPI         = errors.New("abacate: api error")
)

// classifyError maps the SDK's transport/HTTP errors onto the typed sentinels
// above. The SDK surfaces HTTP failures as "fetch: http <code>: <body>", so we
// match on that substring — the concrete *fetch.HTTPError lives in an internal
// package and cannot be type-asserted from here.
func classifyError(err error) error {
	if err == nil {
		return nil
	}
	msg := err.Error()
	switch {
	case strings.Contains(msg, "http 429"):
		return fmt.Errorf("%w: %v", ErrRateLimited, err)
	case strings.Contains(msg, "http 404"):
		return fmt.Errorf("%w: %v", ErrNotFound, err)
	default:
		return err
	}
}

// apiErr converts an unsuccessful APIResponse envelope into an error.
func apiErr(success bool, errMsg *string) error {
	if success {
		return nil
	}
	if errMsg != nil && strings.TrimSpace(*errMsg) != "" {
		return fmt.Errorf("%w: %s", ErrAPI, *errMsg)
	}
	return fmt.Errorf("%w: request unsuccessful", ErrAPI)
}
