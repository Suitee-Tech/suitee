package service

import (
	"context"
	"time"

	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
)

type LeadSLAService struct {
	leadRepo lead.Repository
	eventBus events.EventBus
}

func NewLeadSLAService(lRepo lead.Repository, eBus events.EventBus) *LeadSLAService {
return &LeadSLAService{
leadRepo: lRepo,
eventBus: eBus,
}
}

// In a real application, this would be a cron job
func (s *LeadSLAService) CheckSLAViolations(ctx context.Context) error {
// 1. Find leads in 'new' status older than 2 hours
threshold := time.Now().Add(-2 * time.Hour)

// Assuming there's a method for this, otherwise we'd need to add it to the repo interface
// For demonstration, let's just log
_ = threshold

// leads, err := s.leadRepo.FindSLAViolations(ctx, "new", threshold)
// if err != nil { return err }

// 2. Re-assign or alert
// for _, l := range leads {
//     // Logic to re-assign or send alert event
// }

return nil
}
