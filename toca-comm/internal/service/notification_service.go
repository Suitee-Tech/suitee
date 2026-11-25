package service

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-comm/internal/domain/notification"
)

// NotificationService roteia uma Notification (email, whatsapp, sms,
// etc.) para o serviço de canal correspondente. Mantém um único ponto
// de entrada para todos os callers HTTP — o switch por tipo fica aqui
// em vez de espalhar pelos handlers.
//
// WhatsApp é agora exclusivamente via OpenWA (Baileys); a Meta Cloud API
// foi descontinuada. TypeWhatsApp delega para OpenWAService.Send().
type NotificationService struct {
	emailService *EmailService
	openWASvc    *OpenWAService // substitui WhatsAppService (Meta)
	smsService   *SMSService
}

// NewNotificationService constrói o serviço com e-mail como canal base.
// WhatsApp é wirado via WithOpenWAService; SMS via WithSMSService.
func NewNotificationService(emailService *EmailService) *NotificationService {
	return &NotificationService{emailService: emailService}
}

// WithOpenWAService wires o dispatcher WhatsApp via OpenWA (Baileys).
// Quando não wirado, envios de TypeWhatsApp falham com erro descritivo.
// Caller deve tratar como "canal indisponível" e não quebrar o pipeline.
func (s *NotificationService) WithOpenWAService(svc *OpenWAService) *NotificationService {
	s.openWASvc = svc
	return s
}

// WithSMSService wires o dispatcher SMS Zenvia — opcional.
// Quando ausente, envios TypeSMS falham com erro descritivo.
func (s *NotificationService) WithSMSService(svc *SMSService) *NotificationService {
	s.smsService = svc
	return s
}

func (s *NotificationService) Send(ctx context.Context, n *notification.Notification) error {
	switch n.Type {
	case notification.TypeEmail:
		return s.sendEmail(ctx, n)
	case notification.TypeWhatsApp:
		return s.sendWhatsApp(ctx, n)
	case notification.TypeSMS:
		return s.sendSMS(ctx, n)
	default:
		return fmt.Errorf("notification type not supported: %s", n.Type)
	}
}

func (s *NotificationService) sendEmail(ctx context.Context, n *notification.Notification) error {
	if s.emailService == nil {
		return errors.New("email service not configured")
	}
	if err := s.emailService.SendRawEmail(ctx, n.Recipient, n.Subject, n.Content); err != nil {
		n.Status = notification.StatusFailed
		n.Error = err.Error()
		return err
	}
	n.Status = notification.StatusSent
	now := time.Now()
	n.SentAt = &now
	return nil
}

// sendWhatsApp dispatcha via OpenWA (Baileys).
//
// n.TenantID é obrigatório para selecionar a sessão OpenWA correta (1:1 com tenant).
// n.Recipient é o número de telefone do destinatário (E.164 ou formato brasileiro).
// Montagem da mensagem: subject + "\n\n" + content (ou só content se subject vazio).
func (s *NotificationService) sendWhatsApp(ctx context.Context, n *notification.Notification) error {
	// Fix C4: guard nil antes de chamar IsConfigured — evita panic se
	// openWASvc não foi injetado (testes unitários, configuração parcial).
	if s.openWASvc == nil || !s.openWASvc.IsConfigured() {
		return errors.New("openwa service not configured; TypeWhatsApp notifications require OpenWA")
	}
	text := n.Content
	if n.Subject != "" && n.Content != "" {
		text = n.Subject + "\n\n" + n.Content
	} else if n.Subject != "" {
		text = n.Subject
	}
	if _, err := s.openWASvc.Send(ctx, n.TenantID, n.Recipient, text); err != nil {
		n.Status = notification.StatusFailed
		n.Error = err.Error()
		return fmt.Errorf("openwa send: %w", err)
	}
	n.Status = notification.StatusSent
	now := time.Now()
	n.SentAt = &now
	return nil
}

// sendSMS dispatcha via Zenvia REST.
func (s *NotificationService) sendSMS(ctx context.Context, n *notification.Notification) error {
	if s.smsService == nil || !s.smsService.IsConfigured() {
		return errors.New("sms service not configured")
	}
	res, err := s.smsService.Send(ctx, n.Recipient, n.Content)
	if err != nil {
		n.Status = notification.StatusFailed
		n.Error = err.Error()
		return err
	}
	n.Status = notification.StatusSent
	now := time.Now()
	n.SentAt = &now
	if res != nil && res.MessageID != "" {
		n.Error = ""
	}
	return nil
}
