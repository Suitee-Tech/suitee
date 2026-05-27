package service

// GatewayStatusService devolve um snapshot do estado atual do gateway
// de pagamento (Abacate Pay). Alimenta o banner "Modo manual" no
// frontend (Finance.tsx + EsteiraDealDetails) e qualquer audit/log
// que precise discriminar charges criadas no modo manual.
//
// O service é completamente passivo: não cria nenhum side-effect.
// Os valores são fixados na construção (a partir do main.go, onde a
// feature flag FINANCIAL_GATEWAY_DISABLED e o sucesso da inicialização
// do abacateClient são conhecidos).
type GatewayStatusService struct {
	disabled   bool
	configured bool
}

// NewGatewayStatusService recebe:
//   - disabled: true se FINANCIAL_GATEWAY_DISABLED=true (override explícito
//     do operador). Domínio: feature flag.
//   - configured: true se o abacateClient foi inicializado com sucesso (env
//     PAYMENT_GATEWAY_API_KEY presente e cliente respondendo). Domínio:
//     observabilidade de wire-up.
//
// O service relata "MANUAL" sempre que qualquer um dos dois for falso.
// "GATEWAY" requer tanto a flag desligada quanto o client configurado.
func NewGatewayStatusService(disabled, configured bool) *GatewayStatusService {
	return &GatewayStatusService{disabled: disabled, configured: configured}
}

// GatewayMode discrimina o caminho efetivo de cobrança no momento.
//   - GATEWAY: charges recebem checkout/payment_url; reconciliação roda;
//     webhook do gateway atualiza status.
//   - MANUAL: charges são criadas sem checkout; operador registra
//     pagamento via POST /charges/:id/pay (MarkPaid) ou /reconcile-manual.
type GatewayMode string

const (
	GatewayModeGateway GatewayMode = "GATEWAY"
	GatewayModeManual  GatewayMode = "MANUAL"
)

// GatewayStatusDTO é o shape devolvido pelo handler GET /financial/gateway-status.
type GatewayStatusDTO struct {
	Disabled   bool        `json:"disabled"`
	Configured bool        `json:"configured"`
	Mode       GatewayMode `json:"mode"`
	Message    string      `json:"message"`
}

// Get retorna o status atual. Não acessa repositório nem rede — é
// barato e pode ser polled pelo frontend sem cache invalidation.
func (s *GatewayStatusService) Get() GatewayStatusDTO {
	if s.disabled || !s.configured {
		reason := "FINANCIAL_GATEWAY_DISABLED=true"
		if !s.disabled && !s.configured {
			reason = "PAYMENT_GATEWAY_API_KEY ausente ou inválida"
		}
		return GatewayStatusDTO{
			Disabled:   s.disabled,
			Configured: s.configured,
			Mode:       GatewayModeManual,
			Message:    "Pagamentos serão registrados manualmente pelos operadores. Nenhum checkout será criado pelo gateway. Motivo: " + reason + ".",
		}
	}
	return GatewayStatusDTO{
		Disabled:   false,
		Configured: true,
		Mode:       GatewayModeGateway,
		Message:    "Pagamentos serão processados pelo Abacate Pay.",
	}
}
