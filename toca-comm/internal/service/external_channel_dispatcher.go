package service

import (
	"context"
	"errors"
	"fmt"

	"github.com/oginoino/toca/pkg/clients"
	"github.com/oginoino/toca/pkg/logger"
	"github.com/oginoino/toca/toca-comm/internal/repository"
)

// ErrNoRecipient é retornado por DispatchWhatsApp quando userID está vazio
// e não é possível resolver um destinatário. Callers podem usar errors.Is
// para distinguir "descartado intencionalmente" de erros operacionais reais.
var ErrNoRecipient = errors.New("dispatch: no recipient — userID is empty")

// ExternalChannelDispatcher roteia notificações externas (WhatsApp, SMS, e-mail)
// para os canais correspondentes sem expor detalhes de implementação ao EventConsumer.
type ExternalChannelDispatcher interface {
	DispatchWhatsApp(ctx context.Context, tenantID, userID, subject, body string) error
	DispatchSMS(ctx context.Context, tenantID, userID, body string) error
	DispatchEmail(ctx context.Context, tenantID, userID, subject, bodyHTML string) error
}

// DirectWhatsAppDispatcher é uma extensão opcional do ExternalChannelDispatcher
// para envio WhatsApp direto para um número de telefone (signatários externos
// que não são corretores e portanto não estão no CRM).
//
// O OpenWAExternalDispatcher implementa esta interface.
// Código que precisa do envio direto (ex.: event_consumer com envelope_activated)
// faz type-assertion: dd, ok := dispatcher.(DirectWhatsAppDispatcher)
type DirectWhatsAppDispatcher interface {
	DispatchDirectWhatsApp(ctx context.Context, tenantID, phone, msg string) error
}

// PhoneFallbackWhatsAppDispatcher permite informar um telefone conhecido (por exemplo,
// retornado por ListCompanyMembersInternal) caso o usuário não esteja em crm.brokers.
type PhoneFallbackWhatsAppDispatcher interface {
	DispatchWhatsAppWithPhone(ctx context.Context, tenantID, userID, fallbackPhone, subject, body string) error
}

// ────────────────────────────────────────────────────────────────────────────────
// OpenWAExternalDispatcher — implementação real via OpenWA (Baileys).
//
// Estratégia de roteamento:
//   - DispatchWhatsApp: resolve o telefone do destinatário via CRM/Auth/DB e envia
//     pelo número do tenant (sessão OpenWA).
//   - DispatchSMS / DispatchEmail: delegam para a SMSService e EmailService
//     injetados opcionalmente (podem ser nil → Noop com log).
//
// Multi-tenant: cada tenant tem sua própria sessão OpenWA (sessionID = tenantID).
// A sessão precisa estar CONNECTED para que o envio funcione; se não estiver,
// o OpenWAService retorna ErrOpenWASessionNotFound — erro logado, não propagado
// (degradação silenciosa, não quebra o pipeline de eventos).
// ────────────────────────────────────────────────────────────────────────────────
type OpenWAExternalDispatcher struct {
	openWA        *OpenWAService
	crmClient     *clients.CrmClient // resolve telefone do broker/usuário
	authClient    *clients.AuthClient // fallback: telefone de membros internos (gestor/admin)
	phoneResolver repository.RecipientPhoneResolver
	smsService    *SMSService   // opcional
	emailService  *EmailService // opcional
}

// OpenWAExternalDispatcherConfig agrupa as dependências do construtor.
type OpenWAExternalDispatcherConfig struct {
	OpenWA        *OpenWAService
	CRMClient     *clients.CrmClient
	AuthClient    *clients.AuthClient
	PhoneResolver repository.RecipientPhoneResolver
	SMSService    *SMSService   // opcional
	EmailService  *EmailService // opcional
}

// NewOpenWAExternalDispatcher constrói o dispatcher concreto.
// openWA e crmClient são obrigatórios; os demais são opcionais.
func NewOpenWAExternalDispatcher(cfg OpenWAExternalDispatcherConfig) *OpenWAExternalDispatcher {
	return &OpenWAExternalDispatcher{
		openWA:        cfg.OpenWA,
		crmClient:     cfg.CRMClient,
		authClient:    cfg.AuthClient,
		phoneResolver: cfg.PhoneResolver,
		smsService:    cfg.SMSService,
		emailService:  cfg.EmailService,
	}
}

// DispatchWhatsApp envia uma mensagem WhatsApp ao destinatário via OpenWA.
//
// userID é o accountID/brokerID do destinatário interno (corretor, gestor).
// Quando vazio (alertas SLA tenantwide), loga e retorna nil — sem destinatário
// definido não é possível resolver o telefone.
//
// Fluxo:
//  1. Resolve telefone do destinatário via CRM (FindBrokerByAccountID).
//  2. Chama OpenWAService.Send(tenantID, phone, body).
//  3. Erros de sessão desconectada: logados, não propagados (degradação).
func (d *OpenWAExternalDispatcher) DispatchWhatsApp(ctx context.Context, tenantID, userID, subject, body string) error {
	return d.DispatchWhatsAppWithPhone(ctx, tenantID, userID, "", subject, body)
}

// DispatchWhatsAppWithPhone resolve o telefone do usuário (CRM → fallbackPhone →
// PhoneResolver/Auth) e despacha via OpenWA em nome do tenant.
func (d *OpenWAExternalDispatcher) DispatchWhatsAppWithPhone(ctx context.Context, tenantID, userID, fallbackPhone, subject, body string) error {
	if !d.openWA.IsConfigured() {
		logger.WarnContext(ctx, "openwa_dispatcher: OpenWA not configured, skipping",
			"tenant_id", tenantID, "user_id", userID, "subject", subject)
		return nil
	}

	if userID == "" && fallbackPhone == "" {
		logger.WarnContext(ctx, "openwa_dispatcher: empty userID and phone for WA alert, skipping",
			"tenant_id", tenantID, "subject", subject, "action", "skipped_no_userid")
		return ErrNoRecipient
	}

	phone, err := d.resolvePhone(ctx, tenantID, userID)
	if (err != nil || phone == "") && fallbackPhone != "" {
		phone = fallbackPhone
		err = nil
	}
	if err != nil || phone == "" {
		errMsg := "empty phone"
		if err != nil {
			errMsg = err.Error()
		}
		logger.WarnContext(ctx, "openwa_dispatcher: could not resolve phone, skipping WA dispatch",
			"tenant_id", tenantID, "user_id", userID, "error", errMsg)
		return nil // degradação silenciosa — não quebra o pipeline
	}

	// Montar texto da mensagem: "Assunto\n\nCorpo" quando ambos presentes.
	text := body
	if subject != "" && body != "" {
		text = subject + "\n\n" + body
	} else if subject != "" {
		text = subject
	}

	if _, err := d.openWA.Send(ctx, tenantID, phone, text); err != nil {
		// Sessão desconectada ou número inválido: logar, não propagar.
		logger.WarnContext(ctx, "openwa_dispatcher: send failed (degraded)",
			"tenant_id", tenantID, "user_id", userID, "phone", phone, "error", err.Error())
		return nil
	}

	logger.InfoContext(ctx, "openwa_dispatcher: WA dispatched",
		"tenant_id", tenantID, "user_id", userID, "phone", phone, "subject", subject)
	return nil
}

// DispatchSMS delega para SMSService quando configurado.
func (d *OpenWAExternalDispatcher) DispatchSMS(ctx context.Context, tenantID, userID, body string) error {
	if d.smsService == nil || !d.smsService.IsConfigured() {
		logger.InfoContext(ctx, "openwa_dispatcher: SMS not configured, skipping",
			"tenant_id", tenantID, "user_id", userID)
		return nil
	}
	phone, err := d.resolvePhone(ctx, tenantID, userID)
	if err != nil {
		logger.WarnContext(ctx, "openwa_dispatcher: could not resolve phone for SMS",
			"tenant_id", tenantID, "user_id", userID, "error", err.Error())
		return nil
	}
	if _, err := d.smsService.Send(ctx, phone, body); err != nil {
		return fmt.Errorf("openwa_dispatcher sms: %w", err)
	}
	return nil
}

// DispatchEmail delega para EmailService quando configurado.
func (d *OpenWAExternalDispatcher) DispatchEmail(ctx context.Context, tenantID, userID, subject, bodyHTML string) error {
	if d.emailService == nil {
		logger.InfoContext(ctx, "openwa_dispatcher: email service not configured, skipping",
			"tenant_id", tenantID, "user_id", userID)
		return nil
	}
	email, err := d.resolveEmail(ctx, tenantID, userID)
	if err != nil {
		logger.WarnContext(ctx, "openwa_dispatcher: could not resolve email",
			"tenant_id", tenantID, "user_id", userID, "error", err.Error())
		return nil
	}
	if err := d.emailService.SendRawEmail(ctx, email, subject, bodyHTML); err != nil {
		return fmt.Errorf("openwa_dispatcher email: %w", err)
	}
	return nil
}

// DispatchDirectWhatsApp envia uma mensagem WhatsApp diretamente para o
// número de telefone informado, sem resolução via CRM.
// Usado para signatários externos que não são corretores.
func (d *OpenWAExternalDispatcher) DispatchDirectWhatsApp(ctx context.Context, tenantID, phone, msg string) error {
	if !d.openWA.IsConfigured() {
		logger.InfoContext(ctx, "openwa_dispatcher: OpenWA not configured, skipping direct WA",
			"tenant_id", tenantID, "phone", phone)
		return nil
	}
	if phone == "" {
		logger.WarnContext(ctx, "openwa_dispatcher: empty phone for direct WA, skipping",
			"tenant_id", tenantID)
		return nil
	}
	if _, err := d.openWA.Send(ctx, tenantID, phone, msg); err != nil {
		logger.WarnContext(ctx, "openwa_dispatcher: direct WA send failed (degraded)",
			"tenant_id", tenantID, "phone", phone, "error", err.Error())
		return nil // degradação silenciosa
	}
	logger.InfoContext(ctx, "openwa_dispatcher: direct WA dispatched",
		"tenant_id", tenantID, "phone", phone)
	return nil
}

// resolvePhone busca o telefone em crm.brokers (FindBrokerByID), depois no
// phoneResolver (crm.brokers → toca_auth.accounts) e por fim via AuthClient.
func (d *OpenWAExternalDispatcher) resolvePhone(ctx context.Context, tenantID, userID string) (string, error) {
	if userID == "" {
		return "", fmt.Errorf("userID is empty, cannot resolve phone")
	}
	if d.crmClient != nil {
		if broker, err := d.crmClient.FindBrokerByID(ctx, tenantID, userID); err == nil && broker != nil && broker.Phone != "" {
			return broker.Phone, nil
		}
	}
	if d.phoneResolver != nil {
		if phone, err := d.phoneResolver.ParticipantPhoneByID(ctx, tenantID, userID); err == nil && phone != "" {
			return phone, nil
		}
	}
	if d.authClient != nil {
		if members, err := d.authClient.ListCompanyMembersInternal(ctx, tenantID, ""); err == nil {
			for _, m := range members {
				if m.AccountID == userID && m.IsActive && m.Phone != "" {
					return m.Phone, nil
				}
			}
		}
	}
	return "", fmt.Errorf("phone not found for user %s in tenant %s", userID, tenantID)
}

// resolveEmail busca o e-mail do broker no CRM via FindBrokerByID.
func (d *OpenWAExternalDispatcher) resolveEmail(ctx context.Context, tenantID, userID string) (string, error) {
	if d.crmClient == nil {
		return "", fmt.Errorf("crm client not configured")
	}
	if userID == "" {
		return "", fmt.Errorf("userID (brokerID) is empty, cannot resolve email")
	}
	broker, err := d.crmClient.FindBrokerByID(ctx, tenantID, userID)
	if err != nil {
		return "", fmt.Errorf("resolveEmail FindBrokerByID: %w", err)
	}
	if broker == nil || broker.Email == "" {
		return "", fmt.Errorf("email not found for broker %s in tenant %s", userID, tenantID)
	}
	return broker.Email, nil
}

// ────────────────────────────────────────────────────────────────────────────────
// NoopExternalDispatcher — usado em testes unitários sem infra real.
// ────────────────────────────────────────────────────────────────────────────────
type NoopExternalDispatcher struct{}

func (d *NoopExternalDispatcher) DispatchWhatsApp(ctx context.Context, tenantID, userID, subject, body string) error {
	logger.Info("noop external dispatch: whatsapp", "tenant_id", tenantID, "user_id", userID, "subject", subject)
	return nil
}

func (d *NoopExternalDispatcher) DispatchSMS(ctx context.Context, tenantID, userID, body string) error {
	logger.Info("noop external dispatch: sms", "tenant_id", tenantID, "user_id", userID)
	return nil
}

func (d *NoopExternalDispatcher) DispatchEmail(ctx context.Context, tenantID, userID, subject, bodyHTML string) error {
	logger.Info("noop external dispatch: email", "tenant_id", tenantID, "user_id", userID, "subject", subject)
	return nil
}
