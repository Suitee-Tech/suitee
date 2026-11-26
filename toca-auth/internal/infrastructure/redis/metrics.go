package redis

import "github.com/oginoino/toca/pkg/metrics"

// SetRedisUp updates the toca_auth_redis_up gauge.
// Call with true when a Ping succeeds, false when it fails.
func SetRedisUp(up bool) {
	metrics.SetAuthRedisUp(up)
}

// RecordRedisError increments toca_auth_redis_errors_total for the given
// operation name (e.g. "set", "get", "del", "ping").
func RecordRedisError(operation string) {
	metrics.IncAuthRedisError(operation)
}
