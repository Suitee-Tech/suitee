package app

import (
	"testing"
	"time"

	service "github.com/oginoino/toca/toca-portal/internal/services"
)

func TestWave4SchedulerStopIsIdempotentAndWaitsCleanly(t *testing.T) {
	repo := &stubSchedulerIntegRepo{}
	syncSvc := service.NewSyncService(nil, repo, nil, nil)
	s := NewScheduler(repo, syncSvc).WithInterval(10 * time.Millisecond)

	s.Start()
	time.Sleep(15 * time.Millisecond)
	s.Stop()
	// Calling Stop a second time must not panic on closed channel.
	s.Stop()
}
