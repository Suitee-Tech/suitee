package settings

import "context"

type CompanySettingsRepository interface {
	GetByTenantID(ctx context.Context, tenantID string) (*CompanySettings, error)
	Upsert(ctx context.Context, settings *CompanySettings) error
}

type AppearanceRepository interface {
	GetByTenantID(ctx context.Context, tenantID string) (*AppearanceSettings, error)
	Upsert(ctx context.Context, settings *AppearanceSettings) error
}

type PermissionsRepository interface {
	GetByTenantID(ctx context.Context, tenantID string) (*RolePermissions, error)
	Upsert(ctx context.Context, settings *RolePermissions) error
}

type NotificationSettingsRepository interface {
	GetByTenantID(ctx context.Context, tenantID string) (*NotificationSettings, error)
	Upsert(ctx context.Context, settings *NotificationSettings) error
}

type WebhookRepository interface {
	Create(ctx context.Context, webhook *WebhookEndpoint) error
	GetByID(ctx context.Context, id string) (*WebhookEndpoint, error)
	ListByTenantID(ctx context.Context, tenantID string) ([]WebhookEndpoint, error)
	Update(ctx context.Context, webhook *WebhookEndpoint) error
	Delete(ctx context.Context, id string) error
}

type APIKeyRepository interface {
	Create(ctx context.Context, apiKey *APIKey) error
	ListByTenantID(ctx context.Context, tenantID string) ([]APIKey, error)
	Revoke(ctx context.Context, id string) error
}
