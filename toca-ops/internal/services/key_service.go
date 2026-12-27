package services

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/oginoino/toca/toca-ops/internal/models/key"
)

type KeyService struct {
	repo            key.Repository
	guaranteePolicy GuaranteePolicyReader
}

func NewKeyService(repo key.Repository) *KeyService {
	return &KeyService{repo: repo}
}

func (s *KeyService) WithGuaranteePolicy(reader GuaranteePolicyReader) *KeyService {
	s.guaranteePolicy = reader
	return s
}

func (s *KeyService) Create(ctx context.Context, k *key.Key) error {
	if k.PropertyID == "" {
		return fmt.Errorf("property_id is required")
	}
	if k.Code == "" {
		return fmt.Errorf("code is required")
	}
	return s.repo.Create(ctx, k)
}

func (s *KeyService) GetByID(ctx context.Context, tenantID, id string) (*key.Key, error) {
	k, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if k == nil {
		return nil, fmt.Errorf("key not found")
	}
	return k, nil
}

func (s *KeyService) Delete(ctx context.Context, tenantID, id string) error {
	return s.repo.Delete(ctx, tenantID, id)
}

func (s *KeyService) List(ctx context.Context, tenantID, propertyID, status string, limit, offset int64) ([]*key.Key, int64, error) {
	return s.repo.List(ctx, tenantID, propertyID, status, limit, offset)
}

func (s *KeyService) CheckOut(ctx context.Context, tenantID, id, checkedOutBy string) (*key.Key, error) {
	return s.CheckOutWithOptions(ctx, tenantID, id, checkedOutBy, false, "")
}

// CheckOutWithOptions enforces the rental guarantee gate on keys linked to a
// contract (legacy keys without GuaranteeStatus are never blocked).
func (s *KeyService) CheckOutWithOptions(ctx context.Context, tenantID, id, checkedOutBy string, override bool, reason string) (*key.Key, error) {
	k, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if k == nil {
		return nil, fmt.Errorf("key not found")
	}
	if k.Status == key.StatusCheckedOut {
		return nil, fmt.Errorf("key is already checked out")
	}
	if k.GuaranteeStatus != "" && k.GuaranteeStatus != "GARANTIA_ATIVA" &&
		requiresActiveGuaranteeForKeys(ctx, s.guaranteePolicy, tenantID) {
		if !override || strings.TrimSpace(reason) == "" {
			return nil, ErrGuaranteeRequiredForKeys
		}
		k.GuaranteeOverrideReason = strings.TrimSpace(reason)
	}

	now := time.Now()
	k.Status = key.StatusCheckedOut
	k.CheckedOutBy = checkedOutBy
	k.CheckedOutAt = &now
	k.ReturnedAt = nil

	if err := s.repo.Update(ctx, k); err != nil {
		return nil, err
	}
	return k, nil
}

// LinkContractOnSigned attaches contract guarantee metadata to keys of the
// property that are unassigned or already linked to the same contract.
func (s *KeyService) LinkContractOnSigned(ctx context.Context, tenantID, propertyID, contractID, guaranteeStatus, occurredAt string) error {
	if s == nil || s.repo == nil || strings.TrimSpace(tenantID) == "" || strings.TrimSpace(propertyID) == "" || strings.TrimSpace(contractID) == "" || strings.TrimSpace(guaranteeStatus) == "" {
		return nil
	}
	var offset int64
	const pageSize int64 = 100
	for {
		keys, total, err := s.repo.List(ctx, tenantID, propertyID, "", pageSize, offset)
		if err != nil {
			return err
		}
		for _, k := range keys {
			if k == nil {
				continue
			}
			if k.ContractID != "" && k.ContractID != contractID {
				continue
			}
			if isGuaranteeEventStale(k.LastGuaranteeEventAt, occurredAt) {
				continue
			}
			k.ContractID = contractID
			k.GuaranteeStatus = guaranteeStatus
			if strings.TrimSpace(occurredAt) != "" {
				k.LastGuaranteeEventAt = strings.TrimSpace(occurredAt)
			}
			if err := s.repo.Update(ctx, k); err != nil {
				return err
			}
		}
		offset += int64(len(keys))
		if offset >= total || len(keys) == 0 {
			break
		}
	}
	return nil
}

// UpdateGuaranteeStatusAt syncs deal.guarantee.* events into ops.keys linked
// to contractID, ignoring stale out-of-order timestamps.
func (s *KeyService) UpdateGuaranteeStatusAt(ctx context.Context, tenantID, contractID, status, occurredAt string) error {
	if s == nil || s.repo == nil || strings.TrimSpace(tenantID) == "" || strings.TrimSpace(contractID) == "" || strings.TrimSpace(status) == "" {
		return nil
	}
	var offset int64
	const pageSize int64 = 100
	for {
		keys, total, err := s.repo.List(ctx, tenantID, "", "", pageSize, offset)
		if err != nil {
			return err
		}
		for _, k := range keys {
			if k == nil || k.ContractID != contractID {
				continue
			}
			if isGuaranteeEventStale(k.LastGuaranteeEventAt, occurredAt) {
				continue
			}
			k.GuaranteeStatus = status
			if strings.TrimSpace(occurredAt) != "" {
				k.LastGuaranteeEventAt = strings.TrimSpace(occurredAt)
			}
			if err := s.repo.Update(ctx, k); err != nil {
				return err
			}
		}
		offset += int64(len(keys))
		if offset >= total || len(keys) == 0 {
			break
		}
	}
	return nil
}

func (s *KeyService) CheckIn(ctx context.Context, tenantID, id string) (*key.Key, error) {
	k, err := s.repo.GetByID(ctx, tenantID, id)
	if err != nil {
		return nil, err
	}
	if k == nil {
		return nil, fmt.Errorf("key not found")
	}
	if k.Status == key.StatusAvailable {
		return nil, fmt.Errorf("key is already available")
	}

	now := time.Now()
	k.Status = key.StatusAvailable
	k.CheckedOutBy = ""
	k.CheckedOutAt = nil
	k.ReturnedAt = &now

	if err := s.repo.Update(ctx, k); err != nil {
		return nil, err
	}
	return k, nil
}
