package services

import (
	"fmt"
	"strconv"
	"strings"
	"time"
	_ "time/tzdata"

	"github.com/oginoino/toca/pkg/money"
)

var brtLoc = func() *time.Location {
	if loc, err := time.LoadLocation("America/Sao_Paulo"); err == nil {
		return loc
	}
	return time.FixedZone("BRT", -3*3600)
}()

func formatDateTimePtBR(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	if len(s) == 10 {
		if t, err := time.Parse("2006-01-02", s); err == nil {
			return t.Format("02/01/2006")
		}
	}
	for _, layout := range []string{time.RFC3339Nano, time.RFC3339} {
		if t, err := time.Parse(layout, s); err == nil {
			return t.In(brtLoc).Format("02/01/2006 15:04")
		}
	}
	return s
}

func formatCurrencyAny(v any) string {
	switch t := v.(type) {
	case float64:
		return formatCurrencyBRLFromFloat(t)
	case int:
		return formatCurrencyBRLFromFloat(float64(t))
	case int64:
		return formatCurrencyBRLFromFloat(float64(t))
	case string:
		if f, err := strconv.ParseFloat(strings.TrimSpace(t), 64); err == nil && f > 0 {
			return formatCurrencyBRLFromFloat(f)
		}
		return formatCurrencyBRL(t)
	default:
		return ""
	}
}

func checklistStatusColor(status string) string {
	s := strings.ToUpper(strings.TrimSpace(status))
	switch s {
	case "APPROVED":
		return "green"
	case "REJECTED":
		return "red"
	case "UPLOADED":
		return "yellow"
	case "PENDING":
		return "gray"
	default:
		return statusColorFromStatus(status)
	}
}

func formatCurrencyBRL(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	low := strings.ToLower(s)
	if strings.Contains(low, "r$") {
		return s
	}
	clean := make([]rune, 0, len(s))
	for _, r := range s {
		if (r >= '0' && r <= '9') || r == '.' || r == ',' {
			clean = append(clean, r)
		}
	}
	x := strings.ReplaceAll(string(clean), ".", "")
	x = strings.ReplaceAll(x, ",", ".")
	f, err := strconv.ParseFloat(x, 64)
	if err != nil || f <= 0 {
		return s
	}
	return formatCurrencyBRLFromFloat(f)
}

// formatCurrencyBRLFromFloat delega ao formatador compartilhado (`pkg/money`):
// o chat, os e-mails e o recibo precisam escrever o mesmo "R$ 60.000".
func formatCurrencyBRLFromFloat(f float64) string {
	if f <= 0 {
		return ""
	}
	return money.BRLWhole(f)
}

func humanizePropertyType(t string) string {
	s := strings.ToLower(strings.TrimSpace(t))
	switch s {
	case "apartment", "apartamento", "apto":
		return "Apartamento"
	case "house", "casa":
		return "Casa"
	case "commercial", "comercial":
		return "Comercial"
	case "land", "terreno":
		return "Terreno"
	default:
		return strings.TrimSpace(t)
	}
}

func humanizePropertyStatus(st string) string {
	s := strings.ToLower(strings.TrimSpace(st))
	switch s {
	case "prospecting", "captacao", "captação":
		return "Em captação"
	case "in_portfolio", "portfolio", "portfólio":
		return "Em portfólio"
	case "published", "anunciado":
		return "Anunciado"
	case "negotiation", "em_negociacao", "em_negociação":
		return "Em negociação"
	case "closed", "fechado":
		return "Fechado"
	case "sold", "vendido":
		return "Vendido"
	case "rented", "alugado":
		return "Alugado"
	default:
		return strings.TrimSpace(st)
	}
}

func humanizeDealStage(st string) string {
	s := strings.ToUpper(strings.TrimSpace(st))
	switch s {
	case "NEGOTIATION":
		return "Negociação"
	case "PROPOSAL":
		return "Proposta"
	case "ANALYSIS":
		return "Análise"
	case "CONTRACT":
		return "Contrato"
	case "CONVERTED":
		return "Convertido"
	case "CANCELLED":
		return "Cancelado"
	default:
		return strings.TrimSpace(st)
	}
}

func humanizeDealType(t string) string {
	s := strings.ToUpper(strings.TrimSpace(t))
	switch s {
	case "SALE":
		return "Venda"
	case "RENT":
		return "Locação"
	default:
		return strings.TrimSpace(t)
	}
}

func humanizeLeadStatus(st string) string {
	s := strings.ToLower(strings.TrimSpace(st))
	switch s {
	case "novo", "new":
		return "Novo"
	case "contato", "contact", "contacted", "em_contato", "em contato":
		return "Em contato"
	case "qualificado", "qualified":
		return "Qualificado"
	case "agendado", "scheduled":
		return "Agendado"
	case "visit_scheduled", "visita_agendada":
		return "Visita agendada"
	case "proposta", "proposal":
		return "Proposta"
	case "negociacao", "negociação", "negotiation":
		return "Negociação"
	case "convertido", "converted":
		return "Convertido"
	case "perdido", "lost":
		return "Perdido"
	case "desqualificado", "disqualified":
		return "Desqualificado"
	case "inativo", "inactive":
		return "Inativo"
	case "arquivado", "archived":
		return "Arquivado"
	case "aguardando", "waiting":
		return "Aguardando"
	case "aceito", "accepted":
		return "Aceito"
	case "rejeitado", "rejected":
		return "Rejeitado"
	case "aprovado", "approved":
		return "Aprovado"
	default:
		x := strings.TrimSpace(st)
		if x == "" {
			return ""
		}
		r := []rune(x)
		if len(r) == 0 {
			return ""
		}
		r[0] = []rune(strings.ToUpper(string(r[0])))[0]
		return string(r)
	}
}

func humanizeChecklistCategory(c string) string {
	s := strings.ToLower(strings.TrimSpace(c))
	switch s {
	case "identity":
		return "Identidade"
	case "income":
		return "Renda"
	case "property":
		return "Imóvel"
	case "contract":
		return "Contrato"
	case "other":
		return "Outros"
	default:
		return strings.TrimSpace(c)
	}
}

func humanizeChecklistStatus(st string) string {
	s := strings.ToUpper(strings.TrimSpace(st))
	switch s {
	case "PENDING":
		return "Pendente"
	case "SOLICITED":
		return "Solicitado"
	case "UPLOADED":
		return "Enviado"
	case "APPROVED":
		return "Aprovado"
	case "REJECTED":
		return "Reprovado"
	default:
		return strings.TrimSpace(st)
	}
}

func boolFromAny(v any) bool {
	switch t := v.(type) {
	case bool:
		return t
	case string:
		return strings.EqualFold(strings.TrimSpace(t), "true") || strings.TrimSpace(t) == "1" || strings.EqualFold(strings.TrimSpace(t), "yes")
	case float64:
		return t != 0
	case int:
		return t != 0
	case int64:
		return t != 0
	default:
		return false
	}
}

func firstString(m map[string]any, keys ...string) string {
	if m == nil {
		return ""
	}
	for _, k := range keys {
		v, ok := m[k]
		if !ok || v == nil {
			continue
		}
		switch t := v.(type) {
		case string:
			if strings.TrimSpace(t) != "" {
				return strings.TrimSpace(t)
			}
		case float64:
			if t != 0 {
				return strings.TrimSpace(fmt.Sprintf("%.0f", t))
			}
		case int:
			if t != 0 {
				return strings.TrimSpace(fmt.Sprintf("%d", t))
			}
		case int64:
			if t != 0 {
				return strings.TrimSpace(fmt.Sprintf("%d", t))
			}
		}
	}
	return ""
}

func humanizeOperationalStatus(st string) string {
	switch strings.ToUpper(strings.TrimSpace(st)) {
	case "PENDING":
		return "Pendente"
	case "PAID":
		return "Pago"
	case "OVERDUE":
		return "Em atraso"
	case "TRANSFERRED":
		return "Transferido"
	case "FAILED":
		return "Falhou"
	case "CANCELLED", "CANCELED":
		return "Cancelado"
	case "DRAFT":
		return "Rascunho"
	case "PENDING_SIGNATURE":
		return "Aguardando assinatura"
	case "SIGNED":
		return "Assinado"
	case "ACTIVE":
		return "Ativo"
	case "INACTIVE":
		return "Inativo"
	case "TERMINATED":
		return "Encerrado"
	case "RENEWED":
		return "Renovado"
	case "ACCEPTED":
		return "Aceito"
	case "DECLINED", "REFUSED":
		return "Recusado"
	case "APPROVED":
		return "Aprovado"
	case "REJECTED":
		return "Rejeitado"
	case "EXPIRED":
		return "Expirado"
	case "PARTIAL", "PARTIALLY_PAID":
		return "Parcial"
	case "PROCESSING":
		return "Processando"
	case "WAITING":
		return "Aguardando"
	case "QUEUED":
		return "Na fila"
	case "COMPLETED", "DONE":
		return "Concluído"
	case "CONFIRMED":
		return "Confirmado"
	case "SCHEDULED":
		return "Agendado"
	case "AVAILABLE":
		return "Disponível"
	case "RESERVED":
		return "Reservado"
	case "SOLD":
		return "Vendido"
	case "RENTED":
		return "Alugado"
	case "PUBLISHED":
		return "Publicado"
	case "UNPUBLISHED":
		return "Não publicado"
	case "DELINQUENT":
		return "Inadimplente"
	case "UPCOMING":
		return "A vencer"
	case "DUE":
		return "Vencido"
	case "SETTLED", "CLEARED":
		return "Liquidado"
	case "VOID":
		return "Anulado"
	case "SKIPPED":
		return "Ignorado"
	case "OPEN":
		return "Aberto"
	case "IN_PROGRESS":
		return "Em andamento"
	case "RESOLVED":
		return "Resolvido"
	case "CLOSED":
		return "Fechado"
	case "ENTRY":
		return "Entrada"
	case "EXIT":
		return "Saída"
	case "PERIODIC":
		return "Periódica"
	default:
		return strings.TrimSpace(st)
	}
}
