package repositories

import (
	"context"
	"database/sql"
	"encoding/json"
	"time"

	"github.com/oginoino/toca-core/internal/domain/core/settings"
	"github.com/oginoino/toca/pkg/database"
)

// apiKeyMetadata preserva o KeyHash (`json:"-"` no modelo de domínio) dentro do
// JSONB em core.api_keys.metadata, espelhando webhookMetadata.
type apiKeyMetadata struct {
	ID        interface{} `json:"id,omitempty"`
	TenantID  string      `json:"tenant_id"`
	Name      string      `json:"name"`
	KeyPrefix string      `json:"keyPrefix"`
	KeyHash   string      `json:"key_hash"`
	Scopes    []string    `json:"scopes"`
	IsActive  bool        `json:"isActive"`
	LastUsed  time.Time   `json:"lastUsed"`
	ExpiresAt time.Time   `json:"expiresAt"`
}

func toAPIKeyMetadata(k *settings.APIKey) apiKeyMetadata {
	return apiKeyMetadata{
		ID:        k.ID,
		TenantID:  k.TenantID,
		Name:      k.Name,
		KeyPrefix: k.KeyPrefix,
		KeyHash:   k.KeyHash,
		Scopes:    k.Scopes,
		IsActive:  k.IsActive,
		LastUsed:  k.LastUsed,
		ExpiresAt: k.ExpiresAt,
	}
}

func (m apiKeyMetadata) toDomain(rowID string) settings.APIKey {
	k := settings.APIKey{
		ID:        m.ID,
		TenantID:  m.TenantID,
		Name:      m.Name,
		KeyPrefix: m.KeyPrefix,
		KeyHash:   m.KeyHash,
		Scopes:    m.Scopes,
		IsActive:  m.IsActive,
		LastUsed:  m.LastUsed,
		ExpiresAt: m.ExpiresAt,
	}
	if idMeta, ok := k.ID.(string); !ok || idMeta == "" {
		k.ID = rowID
	}
	return k
}

type apiKeyPostgresRepository struct {
	db *database.PostgresDB
}

func NewAPIKeyPostgresRepository(db *database.PostgresDB) settings.APIKeyRepository {
	return &apiKeyPostgresRepository{db: db}
}

func (r *apiKeyPostgresRepository) Create(ctx context.Context, key *settings.APIKey) error {
	metadata, err := json.Marshal(toAPIKeyMetadata(key))
	if err != nil {
		return err
	}
	query := `INSERT INTO core.api_keys (tenant_id, metadata) VALUES ($1, $2) RETURNING id`
	return r.db.QueryRowContext(ctx, query, key.TenantID, string(metadata)).Scan(&key.ID)
}

func (r *apiKeyPostgresRepository) ListByTenantID(ctx context.Context, tenantID string) ([]settings.APIKey, error) {
	rows, err := r.db.QueryContext(ctx, `
		SELECT id::text, metadata
		FROM core.api_keys
		WHERE tenant_id = $1
		  AND deleted_at IS NULL
		  AND COALESCE((metadata->>'isActive')::boolean, false) = true
		ORDER BY created_at DESC
	`, tenantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make([]settings.APIKey, 0)
	for rows.Next() {
		var id string
		var metadata []byte
		if err := rows.Scan(&id, &metadata); err != nil {
			return nil, err
		}
		var m apiKeyMetadata
		if err := json.Unmarshal(metadata, &m); err != nil {
			return nil, err
		}
		out = append(out, m.toDomain(id))
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return out, nil
}

// Revoke desativa a API key somente dentro do tenant do chamador: o tenant_id
// entra no WHERE junto com o id (P0/C6). Zero linhas afetadas => sql.ErrNoRows,
// para o handler responder 404 em vez de um sucesso falso.
//
// A chave JSON é `isActive` (a mesma que Create grava e que a API devolve em
// settings.APIKey.IsActive): a versão anterior escrevia `is_active` e por isso
// a revogação não aparecia em nenhuma leitura — a chave continuava "Ativa".
func (r *apiKeyPostgresRepository) Revoke(ctx context.Context, tenantID, id string) error {
	res, err := r.db.ExecContext(ctx, "UPDATE core.api_keys SET metadata = jsonb_set(metadata, '{isActive}', 'false'::jsonb) WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL", id, tenantID)
	if err != nil {
		return err
	}
	affected, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if affected == 0 {
		return sql.ErrNoRows
	}
	return nil
}
