package services

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net"
	"net/url"
	"os"
	"regexp"
	"strings"

	"github.com/oginoino/toca-core/internal/domain/core/settings"
	"github.com/oginoino/toca/pkg/audit"
	"github.com/oginoino/toca/pkg/auth"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/pkg/storage"
)

// PermissionsVersionInvalidator invalida o cache de permissões dos
// consumidores (achado A5). Opcional: nil = sem invalidação imediata.
type PermissionsVersionInvalidator interface {
	BumpPermissionsVersion(ctx context.Context, tenantID string) error
}

type SettingsService struct {
	permissionsInvalidator PermissionsVersionInvalidator
	companyRepo            settings.CompanySettingsRepository
	appearanceRepo         settings.AppearanceRepository
	permissionsRepo        settings.PermissionsRepository
	notificationsRepo      settings.NotificationSettingsRepository
	webhookRepo            settings.WebhookRepository
	apiKeyRepo             settings.APIKeyRepository
	storageService         storage.Service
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

// UploadLoginBanner grava a imagem de banner da tela de login enviada pela
// imobiliária e a persiste em AppearanceSettings.LoginBannerURL, que tem
// precedência sobre `LoginBannerPreset` na resolução do frontend
// (toka/src/shared/loginBanners.ts). Reusa o bucket `toca-logos`: é o bucket de
// ativos de marca já provisionado (5MB, jpeg/png/webp/svg) e evita exigir um
// bucket novo na infraestrutura.
func (s *SettingsService) UploadLoginBanner(ctx context.Context, tenantID string, filename string, contentType string, reader io.Reader) (string, error) {
	if s.storageService == nil {
		return "", errors.New("storage service not configured")
	}

	appearance, err := s.appearanceRepo.GetByTenantID(ctx, tenantID)
	if err != nil {
		return "", err
	}
	if appearance == nil {
		appearance = &settings.AppearanceSettings{TenantID: tenantID}
	}

	path, err := s.storageService.Upload(ctx, "toca-logos", filename, contentType, reader)
	if err != nil {
		return "", err
	}

	appearance.TenantID = tenantID
	appearance.LoginBannerURL = path

	if err := s.appearanceRepo.Upsert(ctx, appearance); err != nil {
		return "", err
	}

	return path, nil
}

// ErrInvalidAppearance marca valor recusado na aparência (o handler responde
// 400, não 500).
var ErrInvalidAppearance = errors.New("invalid appearance setting")

// appearanceAssetHosts devolve os hosts que a plataforma considera próprios para
// mídia pública. A fonte primária é o PRÓPRIO provedor de storage (a mesma
// função que grava a URL); as envs ficam como reserva quando não há storage
// injetado.
//
// N4 (reauditoria de 2026-09-20): `loginBannerUrl` e `customDomain` eram
// gravados sem nenhuma validação. A tela de login é PÚBLICA e carrega a imagem
// para todos os usuários do tenant — aceitar URL arbitrária significa permitir
// requisição a terceiros (pixel de rastreio), conteúdo misto e defacement se o
// host remoto mudar de conteúdo. Não é XSS (renderiza em `<img src>`), mas não é
// um campo que o tenant deva apontar para fora.
func (s *SettingsService) appearanceAssetHosts() map[string]struct{} {
	hosts := map[string]struct{}{}
	add := func(raw string) {
		if parsed, err := url.Parse(strings.TrimSpace(raw)); err == nil && parsed.Host != "" {
			hosts[strings.ToLower(parsed.Host)] = struct{}{}
		}
	}

	// FONTE PRIMÁRIA: a própria implementação de storage. `GetURL` é a MESMA
	// função que gravou a URL do banner, então a validação não pode divergir
	// dela. Foi exatamente essa divergência que passou a recusar (400) a imagem
	// recém-enviada: com `STORAGE_PROVIDER=supabase` a URL é montada com
	// `SUPABASE_PUBLIC_URL` (o host que o NAVEGADOR resolve), enquanto a
	// validação olhava só `SUPABASE_URL` — a URL interna do container
	// (`host.docker.internal`). As três implementações só formatam string, então
	// a chamada com nome fictício não toca a rede.
	if s.storageService != nil {
		add(s.storageService.GetURL("toca-logos", "probe"))
	}

	// Reserva para quando não há storage injetado: as envs que pkg/storage usa
	// para montar a URL pública, nas três variantes de provedor.
	for _, envKey := range []string{
		"PUBLIC_UPLOADS_URL", "PUBLIC_GATEWAY_URL", "PUBLIC_API_URL",
		"SUPABASE_PUBLIC_URL", "SUPABASE_URL", "S3_PUBLIC_ENDPOINT",
	} {
		add(os.Getenv(envKey))
	}
	return hosts
}

// Hostname (com ou sem subdomínios) e porta opcional. Aceita rótulo único para
// não recusar `localhost:3000` em desenvolvimento; o que importa é recusar
// esquema, caminho, espaço e afins.
var customDomainRe = regexp.MustCompile(`^[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?)*(:\d{1,5})?$`)

// validateAppearanceFields recusa o que a tela de login pública não deve carregar.
func (s *SettingsService) validateAppearanceFields(req *settings.AppearanceSettings) error {
	if domain := strings.TrimSpace(req.CustomDomain); domain != "" && !customDomainRe.MatchString(domain) {
		return fmt.Errorf("%w: customDomain deve ser um domínio (ex.: crm.suaimobiliaria.com.br), sem esquema nem caminho", ErrInvalidAppearance)
	}
	return validateAppearanceAssetURL(req.LoginBannerURL, s.appearanceAssetHosts())
}

// validateAppearanceAssetURL aceita vazio, caminho relativo (mesma origem) ou
// URL absoluta cujo host seja da própria plataforma.
func validateAppearanceAssetURL(raw string, allowed map[string]struct{}) error {
	value := strings.TrimSpace(raw)
	if value == "" {
		return nil
	}
	// Caminho relativo: o frontend resolve contra a origem da própria aplicação.
	if strings.HasPrefix(value, "/") && !strings.HasPrefix(value, "//") {
		return nil
	}
	parsed, err := url.Parse(value)
	if err != nil {
		return fmt.Errorf("%w: loginBannerUrl inválida", ErrInvalidAppearance)
	}
	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		return fmt.Errorf("%w: loginBannerUrl deve ser http(s) ou um caminho iniciado por /", ErrInvalidAppearance)
	}
	if len(allowed) == 0 {
		// Sem host de plataforma conhecido não há como decidir: falha fechado e
		// exige caminho relativo.
		return fmt.Errorf("%w: loginBannerUrl absoluta exige host da plataforma configurado; use um caminho iniciado por /", ErrInvalidAppearance)
	}
	host := strings.ToLower(parsed.Host)
	if _, ok := allowed[host]; ok {
		return nil
	}
	// Compara também sem porta: a env pode trazer a porta e a URL gravada não.
	hostname := strings.ToLower(parsed.Hostname())
	for candidate := range allowed {
		if bare, _, err := net.SplitHostPort(candidate); err == nil && bare == hostname {
			return nil
		}
		if candidate == hostname {
			return nil
		}
	}
	return fmt.Errorf("%w: loginBannerUrl aponta para host fora da plataforma (%s)", ErrInvalidAppearance, parsed.Host)
}

// Appearance

// Defaults de white-label do painel de login. Fonte única no backend: espelham
// DEFAULT_THEME em toka/src/shared/context/ThemeContext.tsx e o registro de
// presets em toka/src/shared/loginBanners.ts. O `loginBannerPreset` só é
// preenchido quando a imobiliária não enviou imagem própria, para a aba de
// Aparência refletir o que a tela de login realmente mostra.
const (
	DefaultLoginTagline      = "Sua plataforma imobiliária"
	DefaultLoginSubtitle     = "Gerencie leads, automatize sua esteira digital e feche mais negócios com inteligência de dados."
	DefaultLoginBannerPreset = "equipe"
)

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
			ShowLogoLogin:   true,
			DarkModeEnabled: true,
			CustomDomain:    "",
			DomainVerified:  false,
			LoginTagline:    DefaultLoginTagline,
			LoginSubtitle:   DefaultLoginSubtitle,
			// Sem imagem própria: a tela de login usa o preset padrão.
			LoginBannerPreset: DefaultLoginBannerPreset,
			EmailFooter:       "Enviado por Suitee",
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
		result.LoginTagline = DefaultLoginTagline
	}
	if result.LoginSubtitle == "" {
		result.LoginSubtitle = DefaultLoginSubtitle
	}
	// Só cai no preset quando não há imagem própria: com `LoginBannerURL`
	// preenchida o preset é irrelevante (e o registro pode nem ter id).
	if result.LoginBannerPreset == "" && result.LoginBannerURL == "" {
		result.LoginBannerPreset = DefaultLoginBannerPreset
	}

	return result, nil
}

func (s *SettingsService) UpdateAppearance(ctx context.Context, tenantID string, req *settings.AppearanceSettings) error {
	// N4 (reauditoria de 2026-09-20): o upsert gravava qualquer string. Ver
	// `validateAppearanceFields`.
	if err := s.validateAppearanceFields(req); err != nil {
		return err
	}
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
		return &settings.InvalidPermissionMatrixError{UnknownRoles: []string{req.DefaultRole}}
	}

	// P0.2/A6: validação ESTRITA contra o catálogo canônico. Antes os ids
	// desconhecidos eram descartados em silêncio (200 "permissions updated") e
	// as chaves de papel dentro de `Roles` não eram validadas — o operador
	// salvava uma matriz que o servidor não aplicava, e toggles do frontend
	// (catálogo divergente) não tinham efeito.
	catalogIDs := make(map[string]bool, len(auth.PermissionCatalog))
	for _, catPerm := range auth.PermissionCatalog {
		catalogIDs[catPerm.ID] = true
	}
	validRoles := make(map[string]bool, len(auth.AllFunctionalRoles))
	for _, role := range auth.AllFunctionalRoles {
		validRoles[role] = true
	}

	normalized, err := settings.NormalizePermissionMatrix(req.Permissions, catalogIDs, validRoles, auth.AllFunctionalRoles)
	if err != nil {
		return err
	}
	req.Permissions = normalized

	if err := s.permissionsRepo.Upsert(ctx, req); err != nil {
		return err
	}

	// A5: invalida o cache dos consumidores. Best-effort de propósito — o
	// salvamento da matriz não pode falhar porque o Redis está fora; o TTL de
	// 30 s dos consumidores segue como rede de segurança.
	if s.permissionsInvalidator != nil {
		if err := s.permissionsInvalidator.BumpPermissionsVersion(ctx, tenantID); err != nil {
			logger.Warn("permissions matrix saved but cache invalidation failed",
				"tenant_id", tenantID, "error", err.Error())
		}
	}

	// Achado M5 (P2): a matriz de permissões É o mapa de autorização do tenant —
	// sem trilha não há como responder "quem concedeu finance:write a corretor, e
	// quando". A trilha guarda a matriz resultante (ids do catálogo, sem PII).
	audit.Record(ctx, audit.Entry{
		Action:     "settings.permissions_updated",
		EntityType: "role_permissions",
		EntityID:   tenantID,
		After: map[string]any{
			"default_role": req.DefaultRole,
			"permissions":  req.Permissions,
			"custom_roles": req.CustomRoles,
		},
	})

	return nil
}

// WithPermissionsInvalidator injeta o invalidador de cache (achado A5).
func (s *SettingsService) WithPermissionsInvalidator(inv PermissionsVersionInvalidator) *SettingsService {
	s.permissionsInvalidator = inv
	return s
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

// GetEffectivePermissions devolve as permissões do papel para o tenant.
//
// FONTE DE DECISÃO ÚNICA (achado A5): usa `settings.EffectivePermissionsForRole`,
// a mesma regra que o middleware aplica em `RequirePermission`. Antes havia um
// curto-circuito `functional_role == "admin"` → catálogo inteiro, que fazia a
// tela mostrar permissões que o enforcement negava (quando o tenant salvava
// `admin: false` numa linha). Bypass de root continua existindo, mas no eixo de
// PERFIL (`IsRootProfile`), antes de qualquer consulta à matriz.
func (s *SettingsService) GetEffectivePermissions(ctx context.Context, tenantID, functionalRole string) ([]string, error) {
	result, err := s.permissionsRepo.GetByTenantID(ctx, tenantID)
	if err != nil {
		return nil, err
	}

	var stored []settings.Permission
	if result != nil {
		stored = result.Permissions
	}

	return settings.EffectivePermissionsForRole(stored, functionalRole), nil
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
	if err := s.webhookRepo.Create(ctx, req); err != nil {
		return err
	}

	audit.Record(ctx, audit.Entry{
		Action:     "settings.webhook_created",
		EntityType: "webhook_endpoint",
		EntityID:   fmt.Sprint(req.ID),
		After:      map[string]any{"url": req.URL, "events": req.Events},
	})
	return nil
}

func (s *SettingsService) ListWebhooks(ctx context.Context, tenantID string) ([]settings.WebhookEndpoint, error) {
	return s.webhookRepo.ListByTenantID(ctx, tenantID)
}

func (s *SettingsService) UpdateWebhook(ctx context.Context, tenantID string, req *settings.WebhookEndpoint) error {
	req.TenantID = tenantID
	if err := s.webhookRepo.Update(ctx, req); err != nil {
		return err
	}

	// Achado M5 (P2): endpoint de webhook carrega SEGREDO (assinatura HMAC do
	// outbound) — mudar URL/estado é mutação de configuração sensível. O segredo
	// em si nunca entra na trilha.
	audit.Record(ctx, audit.Entry{
		Action:     "settings.webhook_updated",
		EntityType: "webhook_endpoint",
		EntityID:   fmt.Sprint(req.ID),
		After: map[string]any{
			"url":    req.URL,
			"events": req.Events,
			"active": req.Active,
		},
	})
	return nil
}

// DeleteWebhook remove (soft delete) o webhook do tenant do chamador. O
// tenantID é obrigatório: sem ele o repositório filtraria só pelo id e o
// tenant A apagaria o webhook do tenant B (P0/C6).
func (s *SettingsService) DeleteWebhook(ctx context.Context, tenantID, id string) error {
	return s.webhookRepo.Delete(ctx, tenantID, id)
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

// RevokeAPIKey desativa a API key do tenant do chamador. O tenantID é
// obrigatório: sem ele o repositório filtraria só pelo id e o tenant A
// revogaria a chave do tenant B (P0/C6).
func (s *SettingsService) RevokeAPIKey(ctx context.Context, tenantID, id string) error {
	if err := s.apiKeyRepo.Revoke(ctx, tenantID, id); err != nil {
		return err
	}
	// Achado M5 (P2): revogar credencial é evento de controle de acesso — nunca
	// com o valor da chave (só o id).
	audit.Record(ctx, audit.Entry{
		Action:     "settings.api_key_revoked",
		EntityType: "api_key",
		EntityID:   id,
	})
	return nil
}
