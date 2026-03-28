package service

import (
	"context"
	"fmt"
	"log"
	"time"

	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-portal/internal/domain/integration"
	psync "github.com/oginoino/toca/toca-portal/internal/domain/sync"
	"github.com/oginoino/toca/toca-portal/internal/repository/mongodb"
)

type SyncService struct {
	syncRepo    *mongodb.SyncRepository
	integRepo   *mongodb.IntegrationRepository
	feedService *FeedService
	eventBus    events.EventBus
}

func NewSyncService(syncRepo *mongodb.SyncRepository, integRepo *mongodb.IntegrationRepository, feedService *FeedService, eventBus events.EventBus) *SyncService {
	return &SyncService{
		syncRepo:    syncRepo,
		integRepo:   integRepo,
		feedService: feedService,
		eventBus:    eventBus,
	}
}

// TriggerSync manually triggers a sync for an integration
func (s *SyncService) TriggerSync(ctx context.Context, integrationID string) (*psync.PortalSync, error) {
	integ, err := s.integRepo.GetByID(ctx, integrationID)
	if err != nil {
		return nil, err
	}

	if integ.Status != integration.IntegrationActive {
		return nil, fmt.Errorf("integration is not active")
	}

	return s.executeSync(ctx, integ)
}

// executeSync performs the actual sync operation
func (s *SyncService) executeSync(ctx context.Context, integ *integration.PortalIntegration) (*psync.PortalSync, error) {
	// Create sync record
	syncRecord := psync.NewPortalSync(integ.ID, integ.TenantID, integ.Portal)
	if err := s.syncRepo.Create(ctx, syncRecord); err != nil {
		return nil, err
	}

	syncRecord.MarkInProgress()
	_ = s.syncRepo.Update(ctx, syncRecord)

	// Generate and cache the feed
	successCount, failCount, sizeBytes, err := s.feedService.GenerateAndCacheFeed(ctx, integ)
	if err != nil {
		syncRecord.MarkFailed([]string{err.Error()})
		_ = s.syncRepo.Update(ctx, syncRecord)

		// Update integration status
		integ.ConsecutiveFails++
		if integ.ConsecutiveFails >= 3 {
			integ.Status = integration.IntegrationError
			integ.ErrorMessage = fmt.Sprintf("3 consecutive sync failures: %s", err.Error())
		}
		integ.LastSyncStatus = "failed"
		_ = s.integRepo.Update(ctx, integ)

		// Publish sync failed event
		if s.eventBus != nil {
			_ = s.eventBus.Publish(ctx, PortalSyncFailedEvent{
				SyncID:        syncRecord.ID,
				IntegrationID: integ.ID,
				TenantID:      integ.TenantID,
				Portal:        string(integ.Portal),
				Error:         err.Error(),
				Timestamp:     time.Now(),
			})
		}

		return syncRecord, err
	}

	// Mark sync as completed
	syncRecord.MarkCompleted(successCount, failCount, sizeBytes)
	_ = s.syncRepo.Update(ctx, syncRecord)

	// Update integration
	now := time.Now()
	integ.LastSyncAt = &now
	integ.LastSyncStatus = "completed"
	integ.ConsecutiveFails = 0
	integ.ErrorMessage = ""
	_ = s.integRepo.Update(ctx, integ)

	// Publish sync completed event
	if s.eventBus != nil {
		_ = s.eventBus.Publish(ctx, PortalSyncCompletedEvent{
			SyncID:           syncRecord.ID,
			IntegrationID:    integ.ID,
			TenantID:         integ.TenantID,
			Portal:           string(integ.Portal),
			PropertiesSynced: successCount,
			Timestamp:        time.Now(),
		})
	}

	log.Printf("[SyncService] Sync completed for %s (tenant: %s): %d properties synced, %d failed, %d bytes",
		integ.Portal, integ.TenantID, successCount, failCount, sizeBytes)

	return syncRecord, nil
}

// ListSyncs returns sync history for an integration
func (s *SyncService) ListSyncs(ctx context.Context, integrationID string, limit, offset int64) ([]*psync.PortalSync, int64, error) {
	return s.syncRepo.ListByIntegration(ctx, integrationID, limit, offset)
}
