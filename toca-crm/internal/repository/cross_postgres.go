package repository

import (
	"context"
	"encoding/json"

	"github.com/oginoino/toca/pkg/database"
)

// PartnershipSharing is a LOCAL projection of a core.partnerships row, decoded
// from its metadata JSONB. toca-crm does not import the toca-core partnership
// domain — it reads the cross-schema row directly (same pilot pattern as
// toca-financial/internal/repository/cross_postgres.go and the toca-deal
// cross repo) and only needs the slice the shared-leads feature consumes.
//
// The JSONB shape is whatever toca-core's PartnershipRepository persists via
// json.Marshal(*partnership.Partnership) — i.e. the json tags on the
// partnership domain struct: requester_id / target_id / type / status /
// permissions[] / sharing_config{}.
type PartnershipSharing struct {
	ID          string                  `json:"id"`
	RequesterID string                  `json:"requester_id"`
	TargetID    string                  `json:"target_id"`
	Type        string                  `json:"type"`
	Status      string                  `json:"status"`
	Permissions []PartnershipPermission `json:"permissions"`
	Sharing     PartnershipSharingConf  `json:"sharing_config"`
}

// PartnershipPermission mirrors partnership.Permission — a (scope, level)
// pair. Scope is "shared_portfolio" | "leads"; AccessLevel is "view" etc.
type PartnershipPermission struct {
	Scope       string `json:"scope"`
	AccessLevel string `json:"access_level"`
}

// PartnershipSharingConf mirrors partnership.SharingConfig.
type PartnershipSharingConf struct {
	ShareOwnerContact   bool     `json:"share_owner_contact"`
	AllowCoBrokering    bool     `json:"allow_co_brokering"`
	SharedPropertyTypes []string `json:"shared_property_types"`
	SharedRegions       []string `json:"shared_regions"`
}

// HasPermission reports whether the agreement grants the given scope/level.
func (p *PartnershipSharing) HasPermission(scope, accessLevel string) bool {
	if p == nil {
		return false
	}
	for _, perm := range p.Permissions {
		if perm.Scope == scope && perm.AccessLevel == accessLevel {
			return true
		}
	}
	return false
}

// Counterpart returns the OTHER participant id given one participant, or "".
func (p *PartnershipSharing) Counterpart(companyID string) string {
	if p == nil {
		return ""
	}
	switch companyID {
	case p.RequesterID:
		return p.TargetID
	case p.TargetID:
		return p.RequesterID
	default:
		return ""
	}
}

// CrossTenantRepository exposes minimal cross-schema lookups against schemas
// owned by other services. Same pilot pattern as the financial/deal cross
// repos: every schema lives in the same Postgres instance, so we read
// core.partnerships directly. Swap for an HTTP client if the modules ever
// split into distinct databases — the interface stays the same.
type CrossTenantRepository interface {
	// ActivePartnershipsForCompany returns every ACTIVE partnership the
	// company participates in (as requester OR target).
	ActivePartnershipsForCompany(ctx context.Context, companyID string) ([]*PartnershipSharing, error)
}

type crossPostgresRepository struct {
	db *database.PostgresDB
}

func NewCrossPostgresRepository(db *database.PostgresDB) CrossTenantRepository {
	return &crossPostgresRepository{db: db}
}

func (r *crossPostgresRepository) ActivePartnershipsForCompany(ctx context.Context, companyID string) ([]*PartnershipSharing, error) {
	if companyID == "" {
		return nil, nil
	}
	rows, err := r.db.QueryContext(ctx, `
		SELECT metadata
		FROM core.partnerships
		WHERE status = 'active'
		  AND deleted_at IS NULL
		  AND (requester_id::text = $1 OR target_id::text = $1)
		ORDER BY created_at DESC
	`, companyID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]*PartnershipSharing, 0)
	for rows.Next() {
		var metadata []byte
		if err := rows.Scan(&metadata); err != nil {
			return nil, err
		}
		var p PartnershipSharing
		if err := json.Unmarshal(metadata, &p); err != nil {
			return nil, err
		}
		out = append(out, &p)
	}
	return out, rows.Err()
}
