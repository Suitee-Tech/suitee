package services

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"

	"github.com/oginoino/toca-core/internal/domain/core/settings"
	"github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/storage"
)

type SettingsService struct {
	companyRepo       settings.CompanySettingsRepository
	appearanceRepo    settings.AppearanceRepository
	permissionsRepo   settings.PermissionsRepository
	notificationsRepo settings.NotificationSettingsRepository
	webhookRepo       settings.WebhookRepository
	apiKeyRepo        settings.APIKeyRepository
	storageService    storage.Service
}

func NewSettingsService(
	companyRepo settings.CompanySettingsRepository,
	appearanceRepo settings.AppearanceRepository,
	permissionsRepo settings.PermissionsRepository,
	notificationsRepo settings.NotificationSettingsRepository,
	webhookRepo settings.WebhookRepository,
	apiKeyRepo settings.APIKeyRepository,
	storageService storage.Service,
) *SettingsService {
	return &SettingsService{
		companyRepo:       companyRepo,
		appearanceRepo:    appearanceRepo,
		permissionsRepo:   permissionsRepo,
		notificationsRepo: notificationsRepo,
		webhookRepo:       webhookRepo,
		apiKeyRepo:        apiKeyRepo,
		storageService:    storageService,
	}
}

// Company Settings
func (s *SettingsService) GetCompanySettings(ctx context.Context, tenantID string) (*settings.CompanySettings, error) {
	result, err := s.companyRepo.GetByTenantID(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	if result == nil {
		return &settings.CompanySettings{
			TenantID:      tenantID,
			Currency:      "BRL",
			AutoSave:      true,
			CompactTables: false,
		}, nil
	}
	if result.Currency == "" {
		result.Currency = "BRL"
	}
	return result, nil
}

func (s *SettingsService) UpdateCompanySettings(ctx context.Context, tenantID string, req *settings.CompanySettings) error {
	req.TenantID = tenantID
	if idStr, ok := req.ID.(string); ok && idStr == "" {
		req.ID = nil
	}
	return s.companyRepo.Upsert(ctx, req)
}

func (s *SettingsService) UploadCompanyLogo(ctx context.Context, tenantID string, filename string, contentType string, reader io.Reader) (string, error) {
	if s.storageService == nil {
		return "", errors.New("storage service not configured")
	}

	comp, err := s.companyRepo.GetByTenantID(ctx, tenantID)
	if err != nil {
		return "", err
	}
	if comp == nil {
		// Se não existir, criamos um default
		comp = &settings.CompanySettings{
			TenantID: tenantID,
		}
	}

	// Padrão de bucket: toca-logos
	path, err := s.storageService.Upload(ctx, "toca-logos", filename, contentType, reader)
	if err != nil {
		return "", err
	}

	comp.LogoURL = path

	if err := s.companyRepo.Upsert(ctx, comp); err != nil {
		return "", err
	}

	return path, nil
}

// Appearance
func (s *SettingsService) GetAppearance(ctx context.Context, tenantID string) (*settings.AppearanceSettings, error) {
	result, err := s.appearanceRepo.GetByTenantID(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	if result == nil {
		return &settings.AppearanceSettings{
			TenantID:        tenantID,
			PrimaryColor:    "#1C905B",
			AccentColor:     "#00BABC",
			SidebarStyle:    "default",
			Theme:           "auto",
			FontFamily:      "Inter",
			ShowLogoLogin:   false,
			DarkModeEnabled: true,
			CustomDomain:    "",
			DomainVerified:  false,
			LoginTagline:    "Sua plataforma imobiliária",
			EmailFooter:     "Enviado por Suitee",
		}, nil
	}
	// Fallbacks para campos vazios se o documento existir mas faltar dados
	if result.PrimaryColor == "" {
		result.PrimaryColor = "#1C905B"
	}
	if result.AccentColor == "" {
		result.AccentColor = "#00BABC"
	}
	if result.SidebarStyle == "" {
		result.SidebarStyle = "default"
	}
	if result.Theme == "" {
		result.Theme = "auto"
	}
	if result.FontFamily == "" {
		result.FontFamily = "Inter"
	}
	if result.LoginTagline == "" {
		result.LoginTagline = "Sua plataforma imobiliária"
	}

	return result, nil
}

func (s *SettingsService) UpdateAppearance(ctx context.Context, tenantID string, req *settings.AppearanceSettings) error {
	req.TenantID = tenantID
	if idStr, ok := req.ID.(string); ok && idStr == "" {
		req.ID = nil
	}
	return s.appearanceRepo.Upsert(ctx, req)
}

// Permissions
func (s *SettingsService) GetPermissions(ctx context.Context, tenantID string) (*settings.RolePermissions, error) {
	result, err := s.permissionsRepo.GetByTenantID(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	if result == nil {
		return &settings.RolePermissions{
			TenantID:    tenantID,
			DefaultRole: "corretor",
			Permissions: settings.BuildDefaultMatrix(),
		}, nil
	}
	if result.DefaultRole == "" {
		result.DefaultRole = "corretor"
	}
	return result, nil
}

func (s *SettingsService) UpdatePermissions(ctx context.Context, tenantID string, req *settings.RolePermissions) error {
	req.TenantID = tenantID
	if idStr, ok := req.ID.(string); ok && idStr == "" {
		req.ID = nil
	}
	if !auth.IsValidFunctionalRole(req.DefaultRole) {
		return errors.New("invalid default role")
	}

	// Validate permissions against catalog
	validPerms := make([]settings.Permission, 0)
	for _, p := range req.Permissions {
		isValid := false
		for _, catPerm := range auth.PermissionCatalog {
			if p.ID == catPerm.ID {
				isValid = true
				break
			}
		}
		if isValid {
			validPerms = append(validPerms, p)
		}
	}
	req.Permissions = validPerms

	return s.permissionsRepo.Upsert(ctx, req)
}

func (s *SettingsService) GetDefaultRole(ctx context.Context, tenantID string) (string, error) {
	result, err := s.permissionsRepo.GetByTenantID(ctx, tenantID)
	if err != nil {
		return "corretor", err
	}
	if result == nil || result.DefaultRole == "" {
		return "corretor", nil
	}
	return result.DefaultRole, nil
}

func (s *SettingsService) GetEffectivePermissions(ctx context.Context, tenantID, functionalRole string) ([]string, error) {
	var allowedIDs []string
	if functionalRole == auth.FunctionalRoleAdmin {
		for _, p := range auth.PermissionCatalog {
			allowedIDs = append(allowedIDs, p.ID)
		}
		return allowedIDs, nil
	}

	result, err := s.permissionsRepo.GetByTenantID(ctx, tenantID)
	if err != nil {
		return nil, err
	}

	tenantPerms := make(map[string]settings.Permission)
	if result != nil {
		for _, p := range result.Permissions {
			tenantPerms[p.ID] = p
		}
	}

	for _, p := range auth.PermissionCatalog {
		if tp, ok := tenantPerms[p.ID]; ok {
			if tp.Roles[functionalRole] {
				allowedIDs = append(allowedIDs, p.ID)
			}
		} else {
			if p.DefaultRoles[functionalRole] {
				allowedIDs = append(allowedIDs, p.ID)
			}
		}
	}

	return allowedIDs, nil
}

// Notifications
func (s *SettingsService) GetNotificationSettings(ctx context.Context, tenantID string) (*settings.NotificationSettings, error) {
	result, err := s.notificationsRepo.GetByTenantID(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	if result == nil {
		return &settings.NotificationSettings{TenantID: tenantID}, nil
	}
	return result, nil
}

func (s *SettingsService) UpdateNotificationSettings(ctx context.Context, tenantID string, req *settings.NotificationSettings) error {
	req.TenantID = tenantID
	if idStr, ok := req.ID.(string); ok && idStr == "" {
		req.ID = nil
	}
	return s.notificationsRepo.Upsert(ctx, req)
}

// Webhooks
func (s *SettingsService) CreateWebhook(ctx context.Context, tenantID string, req *settings.WebhookEndpoint) error {
	req.TenantID = tenantID
	// Generate secret
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return err
	}
	req.Secret = "whsec_" + hex.EncodeToString(b)
	return s.webhookRepo.Create(ctx, req)
}

func (s *SettingsService) ListWebhooks(ctx context.Context, tenantID string) ([]settings.WebhookEndpoint, error) {
	return s.webhookRepo.ListByTenantID(ctx, tenantID)
}

func (s *SettingsService) UpdateWebhook(ctx context.Context, tenantID string, req *settings.WebhookEndpoint) error {
	req.TenantID = tenantID
	return s.webhookRepo.Update(ctx, req)
}

func (s *SettingsService) DeleteWebhook(ctx context.Context, id string) error {
	return s.webhookRepo.Delete(ctx, id)
}

// API Keys
func (s *SettingsService) GenerateAPIKey(ctx context.Context, tenantID string, req *settings.APIKey) (string, error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	rawKey := "toca_" + hex.EncodeToString(b)

	req.TenantID = tenantID
	req.KeyPrefix = rawKey[:12]

	hash := sha256.Sum256([]byte(rawKey))
	req.KeyHash = hex.EncodeToString(hash[:])

	if err := s.apiKeyRepo.Create(ctx, req); err != nil {
		return "", err
	}
	return rawKey, nil
}

func (s *SettingsService) ListAPIKeys(ctx context.Context, tenantID string) ([]settings.APIKey, error) {
	return s.apiKeyRepo.ListByTenantID(ctx, tenantID)
}

func (s *SettingsService) RevokeAPIKey(ctx context.Context, id string) error {
	return s.apiKeyRepo.Revoke(ctx, id)
}
