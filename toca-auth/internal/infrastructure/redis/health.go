package redis

import (
	"context"
	"time"
)

// StartHealthCheck launches a background goroutine that pings the Redis
// client every interval and updates the toca_auth_redis_up gauge accordingly.
// The goroutine exits when ctx is cancelled (e.g. on graceful shutdown).
func StartHealthCheck(ctx context.Context, c *Client, interval time.Duration) {
	go func() {
		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				pingCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
				err := c.rdb.Ping(pingCtx).Err()
				cancel()
				if err != nil {
					RecordRedisError("ping")
				}
				SetRedisUp(err == nil)
			}
		}
	}()
}
