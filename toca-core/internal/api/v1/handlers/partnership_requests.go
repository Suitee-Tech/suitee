package handlers

import (
	"github.com/oginoino/toca-core/internal/domain/core/partnership"
)

type CreatePartnershipRequest struct {
	TargetID        string                      `json:"target_id" binding:"required"`
	Type            partnership.PartnershipType `json:"type" binding:"required"`
	FinancialConfig partnership.FinancialConfig `json:"financial_config"`
	Permissions     []partnership.Permission    `json:"permissions"`
}

type UpdateFinancialConfigRequest struct {
	FinancialConfig partnership.FinancialConfig `json:"financial_config" binding:"required"`
}

type UpdatePermissionsRequest struct {
	Permissions []partnership.Permission `json:"permissions" binding:"required"`
}

func (r *CreatePartnershipRequest) ToDomain(requesterID string) *partnership.Partnership {
	return &partnership.Partnership{
		RequesterID:     requesterID,
		TargetID:        r.TargetID,
		Type:            r.Type,
		Status:          partnership.PartnershipStatusPending,
		FinancialConfig: r.FinancialConfig,
		Permissions:     r.Permissions,
	}
}
