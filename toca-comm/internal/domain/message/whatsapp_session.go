package message

import "time"

// WhatsAppSession representa o estado da sessão OpenWA persistida por tenant.
//
// Mapeamento 1:1 com a tabela comm.whatsapp_sessions:
//   - sessionID no OpenWA = TenantID do sistema (mapeamento deliberado)
//   - Cada tenant tem isolamento total (seu número, seu histórico)
//
// Status espelha clients.OpenWASessionStatus para evitar dependência do
// pacote clients no domain.
type WhatsAppSession struct {
	ID             string
	TenantID       string
	SessionUUID    string
	Phone          string
	PushName       string
	Status         string
	WebhookID      string
	ConnectedAt    *time.Time
	DisconnectedAt *time.Time
	CreatedAt      time.Time
	UpdatedAt      time.Time
}

// WhatsAppSessionStatus enumera os estados possíveis (espelho de OpenWASessionStatus).
const (
	WhatsAppSessionStatusNotConnected = "NOT_CONNECTED"
	WhatsAppSessionStatusStarting     = "STARTING"
	WhatsAppSessionStatusQRReady      = "QR_READY"
	WhatsAppSessionStatusConnected    = "CONNECTED"
	WhatsAppSessionStatusDisconnected = "DISCONNECTED"
)
