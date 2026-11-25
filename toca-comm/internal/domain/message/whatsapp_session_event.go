package message

import "time"

// WhatsAppSessionEvent representa um evento imutável de mudança de estado
// de sessão OpenWA por tenant. Mapeado em comm.whatsapp_session_events.
//
// Cada linha é append-only: o histórico completo de conexões/desconexões
// fica auditável sem depender do estado atual (comm.whatsapp_sessions).
type WhatsAppSessionEvent struct {
	ID         string
	TenantID   string
	SessionID  string    // = TenantID (sessionName no OpenWA — mapeamento 1:1)
	EventType  string    // constantes WhatsAppSessionEventType*
	StatusRaw  string    // status bruto retornado pelo OpenWA
	Phone      string    // número E.164, presente quando conhecido
	OccurredAt time.Time // when the event happened (UTC)
	Metadata   map[string]any
}

// Constantes de tipo de evento (mirrored from OpenWA session lifecycle).
const (
	// WhatsAppSessionEventConnected — sessão autenticada com sucesso.
	WhatsAppSessionEventConnected = "connected"

	// WhatsAppSessionEventDisconnected — sessão encerrada (logout ou timeout).
	WhatsAppSessionEventDisconnected = "disconnected"

	// WhatsAppSessionEventQRGenerated — QR emitido (aguardando escaneamento).
	WhatsAppSessionEventQRGenerated = "qr_generated"

	// WhatsAppSessionEventFailed — falha ao conectar / sessão expirada.
	WhatsAppSessionEventFailed = "failed"

	// WhatsAppSessionEventDeleted — tenant removeu a sessão manualmente.
	WhatsAppSessionEventDeleted = "deleted"

	// WhatsAppSessionEventStarting — sessão iniciando (aguardando QR ou reconexão).
	WhatsAppSessionEventStarting = "starting"
)

// SessionStatusToEventType mapeia o status canônico do OpenWA para o tipo
// de evento de auditoria. Retorna "" quando o status não gera evento.
func SessionStatusToEventType(status string) string {
	switch status {
	case WhatsAppSessionStatusConnected:
		return WhatsAppSessionEventConnected
	case WhatsAppSessionStatusDisconnected:
		return WhatsAppSessionEventDisconnected
	case WhatsAppSessionStatusQRReady:
		return WhatsAppSessionEventQRGenerated
	case WhatsAppSessionStatusStarting:
		return WhatsAppSessionEventStarting
	case "FAILED":
		return WhatsAppSessionEventFailed
	default:
		return ""
	}
}
