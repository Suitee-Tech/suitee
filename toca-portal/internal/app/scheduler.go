package app

import (
	"context"
	"log"
	"sync"
	"time"

	appCtx "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-portal/internal/domain/integration"
	service "github.com/oginoino/toca/toca-portal/internal/services"
)

// Scheduler handles periodic sync operations for active integrations
type Scheduler struct {
	integRepo   integration.Repository
	syncService *service.SyncService
	locker      service.AdvisoryLocker
	stopCh      chan struct{}
	stopOnce    sync.Once
	wg          sync.WaitGroup
	ctx         context.Context
	cancel      context.CancelFunc
	interval    time.Duration
	sem         chan struct{}
	mu          sync.Mutex
	inFlight    map[string]struct{}
}

func NewScheduler(integRepo integration.Repository, syncService *service.SyncService) *Scheduler {
	return &Scheduler{
		integRepo:   integRepo,
		syncService: syncService,
		stopCh:      make(chan struct{}),
		interval:    5 * time.Minute,
		sem:         make(chan struct{}, 4),
		inFlight:    make(map[string]struct{}),
	}
}

// WithLocker configures a Postgres advisory locker to coordinate ticks and
// integration syncs across replicas.
func (s *Scheduler) WithLocker(locker service.AdvisoryLocker) *Scheduler {
	s.locker = locker
	return s
}

// WithInterval overrides the polling interval (primarily for tests).
func (s *Scheduler) WithInterval(interval time.Duration) *Scheduler {
	if interval > 0 {
		s.interval = interval
	}
	return s
}

// Start begins the scheduler loop
func (s *Scheduler) Start() {
	s.mu.Lock()
	if s.ctx == nil {
		s.ctx, s.cancel = context.WithCancel(context.Background())
	}
	s.mu.Unlock()
	s.wg.Add(1)
	go s.run()
	log.Printf("[Scheduler] Started with interval %v", s.interval)
}

// Stop gracefully stops the scheduler and waits for active sync goroutines to finish.
func (s *Scheduler) Stop() {
	s.stopOnce.Do(func() {
		s.mu.Lock()
		cancel := s.cancel
		s.mu.Unlock()
		if cancel != nil {
			cancel()
		}
		close(s.stopCh)
	})
	s.wg.Wait()
	log.Println("[Scheduler] Stopped")
}

func (s *Scheduler) run() {
	defer s.wg.Done()
	ticker := time.NewTicker(s.interval)
	defer ticker.Stop()

	for {
		select {
		case <-ticker.C:
			s.checkAndSync()
		case <-s.stopCh:
			return
		}
	}
}

func (s *Scheduler) checkAndSync() {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
	defer cancel()

	if s.locker != nil {
		res, releaser, err := s.locker.TryAdvisoryLock(ctx, "toca-portal:scheduler:tick")
		if err != nil {
			log.Printf("[Scheduler] Failed to acquire tick advisory lock: %v", err)
			return
		}
		defer func() { _ = releaser.Release(context.Background()) }()
		if !res.Acquired {
			return
		}
	}

	// Get all active integrations
	integrations, err := s.integRepo.ListActive(ctx)
	if err != nil {
		log.Printf("[Scheduler] Failed to list active integrations: %v", err)
		return
	}

	for _, integ := range integrations {
		if integ == nil || !s.isDueForSync(integ) {
			continue
		}
		if !s.tryBegin(integ.ID) {
			log.Printf("[Scheduler] Sync already in flight for integration %s; skipping", integ.ID)
			continue
		}
		log.Printf("[Scheduler] Triggering sync for integration %s (portal: %s, tenant: %s)",
			integ.ID, integ.Portal, integ.TenantID)

		// Bounded concurrency keeps spikes from spawning unbounded full-tenant
		// fetches while TriggerSync enforces the distributed advisory lock.
		if s.sem == nil {
			s.sem = make(chan struct{}, 4)
		}
		baseCtx := context.Background()
		s.mu.Lock()
		if s.ctx != nil {
			baseCtx = s.ctx
		}
		s.mu.Unlock()

		s.wg.Add(1)
		go func(tenantID, id string) {
			defer s.wg.Done()
			defer s.finish(id)
			select {
			case s.sem <- struct{}{}:
				defer func() { <-s.sem }()
			case <-s.stopCh:
				return
			}
			syncCtx, syncCancel := context.WithTimeout(appCtx.WithTenantID(baseCtx, tenantID), 5*time.Minute)
			defer syncCancel()

			if _, err := s.syncService.TriggerSync(syncCtx, tenantID, id); err != nil {
				log.Printf("[Scheduler] Sync failed for integration %s: %v", id, err)
			}
		}(integ.TenantID, integ.ID)
	}
}

func (s *Scheduler) isDueForSync(integ *integration.PortalIntegration) bool {
	if integ.Status != integration.IntegrationActive {
		return false
	}

	// Never synced before
	if integ.LastSyncAt == nil {
		return true
	}

	// Parse sync frequency
	frequency, err := time.ParseDuration(integ.SyncFrequency)
	if err != nil {
		log.Printf("[Scheduler] Invalid sync frequency '%s' for integration %s", integ.SyncFrequency, integ.ID)
		return false
	}

	return time.Since(*integ.LastSyncAt) >= frequency
}
