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
	stopCh      chan struct{}
	interval    time.Duration
	mu          sync.Mutex
	inFlight    map[string]struct{}
}

func NewScheduler(integRepo integration.Repository, syncService *service.SyncService) *Scheduler {
	return &Scheduler{
		integRepo:   integRepo,
		syncService: syncService,
		stopCh:      make(chan struct{}),
		interval:    5 * time.Minute,
		inFlight:    make(map[string]struct{}),
	}
}

// Start begins the scheduler loop
func (s *Scheduler) Start() {
	go s.run()
	log.Printf("[Scheduler] Started with interval %v", s.interval)
}

// Stop gracefully stops the scheduler
func (s *Scheduler) Stop() {
	close(s.stopCh)
	log.Println("[Scheduler] Stopped")
}

func (s *Scheduler) run() {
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

	// Get all active integrations
	integrations, err := s.integRepo.ListActive(ctx)
	if err != nil {
		log.Printf("[Scheduler] Failed to list active integrations: %v", err)
		return
	}

	for _, integ := range integrations {
		if s.isDueForSync(integ) {
			if !s.tryBegin(integ.ID) {
				log.Printf("[Scheduler] Sync already in flight for integration %s; skipping", integ.ID)
				continue
			}
			log.Printf("[Scheduler] Triggering sync for integration %s (portal: %s, tenant: %s)",
				integ.ID, integ.Portal, integ.TenantID)

			// Execute sync in a goroutine to not block other syncs. The local
			// lease prevents duplicate work when the ticker overlaps; deployments
			// with multiple replicas should add a DB lease around this guard.
			go func(tenantID, id string) {
				defer s.finish(id)
				syncCtx, syncCancel := context.WithTimeout(appCtx.WithTenantID(context.Background(), tenantID), 5*time.Minute)
				defer syncCancel()

				_, err := s.syncService.TriggerSync(syncCtx, tenantID, id)
				if err != nil {
					log.Printf("[Scheduler] Sync failed for integration %s: %v", id, err)
				}
			}(integ.TenantID, integ.ID)
		}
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
