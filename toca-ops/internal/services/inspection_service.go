package services

import (
	"github.com/oginoino/toca/pkg/events"
	"github.com/oginoino/toca/toca-ops/internal/models/inspection"
	"github.com/oginoino/toca/toca-ops/internal/service"
)

type InspectionService = service.InspectionService

type FindingPhotoUpload = service.FindingPhotoUpload

var ErrFindingNotFound = service.ErrFindingNotFound
var ErrTooManyPhotos = service.ErrTooManyPhotos

func NewInspectionService(repo inspection.Repository, eventBus events.EventBus) *InspectionService {
	return service.NewInspectionService(repo, eventBus)
}
