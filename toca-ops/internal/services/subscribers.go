package services

import (
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-ops/internal/service"
)

func NewContractSignedInspectionHandler(inspectionService *InspectionService) events.EventHandler {
	return service.NewContractSignedInspectionHandler(inspectionService)
}
