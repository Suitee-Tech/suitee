package app

import (
	"context"
	"sync/atomic"
	"testing"
	"time"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-portal/internal/domain/integration"
	service "github.com/oginoino/toca/toca-portal/internal/services"
)

type stubAdvisoryLocker struct {
	acquired bool
	calls    atomic.Int32
}

func (l *stubAdvisoryLocker) TryAdvisoryLock(_ context.Context, key string) (database.AdvisoryLockResult, *database.Releaser, error) {
	l.calls.Add(1)
	return database.AdvisoryLockResult{Key: key, Acquired: l.acquired}, &database.Releaser{}, nil
}

type stubSchedulerIntegRepo struct {
	listed atomic.Int32
}

func (r *stubSchedulerIntegRepo) Create(context.Context, *integration.PortalIntegration) error {
	return nil
}
func (r *stubSchedulerIntegRepo) GetByID(context.Context, string, string) (*integration.PortalIntegration, error) {
	return nil, integration.ErrNotFound
}
func (r *stubSchedulerIntegRepo) GetByIDAnyTenant(context.Context, string) (*integration.PortalIntegration, error) {
	return nil, integration.ErrNotFound
}
func (r *stubSchedulerIntegRepo) GetByFeedToken(context.Context, string) (*integration.PortalIntegration, error) {
	return nil, integration.ErrNotFound
}
func (r *stubSchedulerIntegRepo) GetByTenantAndPortal(context.Context, string, integration.PortalType) (*integration.PortalIntegration, error) {
	return nil, nil
}
func (r *stubSchedulerIntegRepo) ListByTenant(context.Context, string) ([]*integration.PortalIntegration, error) {
	return nil, nil
}
func (r *stubSchedulerIntegRepo) ListActive(context.Context) ([]*integration.PortalIntegration, error) {
	r.listed.Add(1)
	return nil, nil
}
func (r *stubSchedulerIntegRepo) Update(context.Context, string, *integration.PortalIntegration) error {
	return nil
}
func (r *stubSchedulerIntegRepo) Delete(context.Context, string, string) error { return nil }

func TestSchedulerSkipsTickWhenAdvisoryLockHeldElsewhere(t *testing.T) {
	repo := &stubSchedulerIntegRepo{}
	locker := &stubAdvisoryLocker{acquired: false}
	syncSvc := service.NewSyncService(nil, repo, nil, nil).WithLocker(locker)
	s := NewScheduler(repo, syncSvc).WithLocker(locker).WithInterval(time.Hour)

	s.checkAndSync()
	if locker.calls.Load() != 1 {
		t.Fatalf("expected advisory lock check, got %d calls", locker.calls.Load())
	}
	if repo.listed.Load() != 0 {
		t.Fatalf("standby pod must not scan ListActive when tick lock is held elsewhere")
	}

	locker.acquired = true
	s.checkAndSync()
	if repo.listed.Load() != 1 {
		t.Fatalf("leader pod should scan ListActive once lock is acquired, got %d", repo.listed.Load())
	}
}
