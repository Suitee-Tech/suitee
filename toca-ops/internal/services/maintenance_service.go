package services

import (
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-ops/internal/models/maintenance"
	"github.com/oginoino/toca/toca-ops/internal/service"
)

type MaintenanceService = service.MaintenanceService

func NewMaintenanceService(repo maintenance.Repository, eventBus events.EventBus) *MaintenanceService {
	return service.NewMaintenanceService(repo, eventBus)
}
