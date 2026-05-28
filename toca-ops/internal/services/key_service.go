package services

import (
	"github.com/oginoino/toca/toca-ops/internal/models/key"
	"github.com/oginoino/toca/toca-ops/internal/service"
)

type KeyService = service.KeyService

func NewKeyService(repo key.Repository) *KeyService {
	return service.NewKeyService(repo)
}
