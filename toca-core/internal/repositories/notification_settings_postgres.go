package repositories

import (
	"context"
	"encoding/json"

	"github.com/oginoino/toca-core/internal/domain/core/settings"
	"github.com/oginoino/toca/pkg/database"
)

type notificationSettingsPostgresRepository struct {
	db *database.PostgresDB
}

func NewNotificationSettingsPostgresRepository(db *database.PostgresDB) settings.NotificationSettingsRepository {
	return &notificationSettingsPostgresRepository{db: db}
}

func (r *notificationSettingsPostgresRepository) GetByTenantID(ctx context.Context, tenantID string) (*settings.NotificationSettings, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM core.notification_settings WHERE tenant_id = $1", tenantID).Scan(&metadata)
	if err != nil {
		if database.IsNoRows(err) {
			return nil, nil
		}
		return nil, err
	}
	var s settings.NotificationSettings
	if err := json.Unmarshal(metadata, &s); err != nil {
		return nil, err
	}
	return &s, nil
}

func (r *notificationSettingsPostgresRepository) Upsert(ctx context.Context, s *settings.NotificationSettings) error {
	metadata, err := json.Marshal(s)
	if err != nil {
		return err
	}
	query := `
		INSERT INTO core.notification_settings (tenant_id, metadata) 
		VALUES ($1, $2)
		ON CONFLICT (tenant_id) DO UPDATE SET metadata = EXCLUDED.metadata
	`
	_, err = r.db.ExecContext(ctx, query, s.TenantID, string(metadata))
	return err
}
