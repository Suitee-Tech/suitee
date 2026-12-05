package handlers

import "github.com/oginoino/toca/pkg/pagination"

const (
	defaultPageLimit = 50
	maxPageLimit     = 200
)

// normalizePaging clamps user-supplied limit/offset to a safe range and
// returns the matching 1-based page index.
func normalizePaging(limit, offset int64) (int64, int64, int) {
	return pagination.NormalizeOffsetLimit(limit, offset, defaultPageLimit, maxPageLimit)
}

func normalizePagingWithDefault(limit, offset, defaultLimit int64) (int64, int64, int) {
	return pagination.NormalizeOffsetLimit(limit, offset, defaultLimit, maxPageLimit)
}
