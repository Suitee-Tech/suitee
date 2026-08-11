package collection

import (
	"errors"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"
)

type Status string

const (
	StatusActive             Status = "ACTIVE"
	StatusNegotiated         Status = "NEGOTIATED"
	StatusGuaranteeActivated Status = "GUARANTEE_ACTIVATED"
	StatusJudicial           Status = "JUDICIAL"
	StatusResolved           Status = "RESOLVED"
)

var (
	ErrInvalidStatusTransition  = errors.New("invalid collection status transition")
	ErrConcurrentModification   = errors.New("collection changed concurrently")
	ErrStatusTransitionRequired = errors.New("collection status must be changed through UpdateStatus")
)

// ValidStatus rejects arbitrary strings before they reach the reporting and
// delinquency state machines.
func ValidStatus(status Status) bool {
	switch status {
	case StatusActive, StatusNegotiated, StatusGuaranteeActivated, StatusJudicial, StatusResolved:
		return true
	default:
		return false
	}
}

// CanTransitionTo enforces a forward-only collection lifecycle. RESOLVED is
// terminal; reopening a paid case requires an explicit compensating workflow,
// not a generic status edit.
func (c *Collection) CanTransitionTo(next Status) bool {
	if c == nil || !ValidStatus(next) {
		return false
	}
	if c.Status == next {
		return true
	}
	switch c.Status {
	case StatusActive:
		return next == StatusNegotiated || next == StatusGuaranteeActivated || next == StatusJudicial || next == StatusResolved
	case StatusNegotiated:
		return next == StatusGuaranteeActivated || next == StatusJudicial || next == StatusResolved
	case StatusGuaranteeActivated:
		return next == StatusJudicial || next == StatusResolved
	case StatusJudicial:
		return next == StatusResolved
	case StatusResolved:
		return false
	default:
		return false
	}
}

// CollectionStats represents collection case statistics
type CollectionStats struct {
	Active             int     `json:"active"`
	Negotiated         int     `json:"negotiated"`
	GuaranteeActivated int     `json:"guarantee_activated"`
	Judicial           int     `json:"judicial"`
	Resolved           int     `json:"resolved"`
	TotalDebt          float64 `json:"total_debt"`
	RecoveredAmount    float64 `json:"recovered_amount"`
}

type Action struct {
	Date        time.Time `json:"date" bson:"date"`
	Type        string    `json:"type" bson:"type"`
	Description string    `json:"description" bson:"description"`
	UserID      string    `json:"user_id" bson:"user_id"`
}

type Collection struct {
	ID               string     `json:"id" bson:"_id"`
	TenantID         string     `json:"tenant_id" bson:"tenant_id"`
	ContractID       string     `json:"contract_id" bson:"contract_id"`
	DebtorID         string     `json:"debtor_id" bson:"debtor_id"`
	DebtorName       string     `json:"debtor_name" bson:"debtor_name"`
	TotalDebt        float64    `json:"total_debt" bson:"total_debt"`
	DaysOverdue      int        `json:"days_overdue" bson:"days_overdue"`
	ChargeIDs        []string   `json:"charge_ids" bson:"charge_ids"`
	Status           Status     `json:"status" bson:"status"`
	Actions          []Action   `json:"actions" bson:"actions"`
	NegotiatedAmount *float64   `json:"negotiated_amount,omitempty" bson:"negotiated_amount,omitempty"`
	NegotiatedDate   *time.Time `json:"negotiated_date,omitempty" bson:"negotiated_date,omitempty"`
	Notes            string     `json:"notes,omitempty" bson:"notes,omitempty"`
	// Judicial — metadados do processo judicial, presente quando a
	// cobrança escalou para JUDICIAL (#448). Embutido no metadata JSONB.
	Judicial *JudicialProcess `json:"judicial,omitempty" bson:"judicial,omitempty"`
	// Guarantee — registro do acionamento da garantia locatícia,
	// presente quando a cobrança escalou para GUARANTEE_ACTIVATED (#447).
	Guarantee *GuaranteeActivation `json:"guarantee,omitempty" bson:"guarantee,omitempty"`
	// SourceEventID — chave de idempotência derivada do header
	// Idempotency-Key. Backed por índice único parcial no PostgreSQL
	// (uq_financial_collections_source_event_id) para evitar duplicatas
	// em re-submissões de criação manual (FIN-COM-12).
	SourceEventID string    `json:"source_event_id,omitempty" bson:"source_event_id,omitempty"`
	CreatedAt     time.Time `json:"created_at" bson:"created_at"`
	UpdatedAt     time.Time `json:"updated_at" bson:"updated_at"`
}

// AddCharge adds a charge ID to the collection if not already present
func (c *Collection) AddCharge(chargeID string) {
	for _, id := range c.ChargeIDs {
		if id == chargeID {
			return
		}
	}
	c.ChargeIDs = append(c.ChargeIDs, chargeID)
	c.UpdatedAt = time.Now()
}

// RecalculateDebt updates total debt and days overdue
func (c *Collection) RecalculateDebt(totalDebt float64, maxDaysOverdue int) {
	c.TotalDebt = totalDebt
	c.DaysOverdue = maxDaysOverdue
	c.UpdatedAt = time.Now()
}

func New(contractID, debtorID, debtorName, tenantID string, totalDebt float64, daysOverdue int, chargeIDs []string) *Collection {
	now := time.Now()
	return &Collection{
		ID:          uuid.New().String(),
		TenantID:    tenantID,
		ContractID:  contractID,
		DebtorID:    debtorID,
		DebtorName:  debtorName,
		TotalDebt:   totalDebt,
		DaysOverdue: daysOverdue,
		ChargeIDs:   chargeIDs,
		Status:      StatusActive,
		Actions:     []Action{},
		CreatedAt:   now,
		UpdatedAt:   now,
	}
}

// ── Processo Judicial (#448) ──

// JudicialStatus — andamento da ação de cobrança no tribunal.
type JudicialStatus string

const (
	JudicialStatusEmTramite            JudicialStatus = "EM_TRAMITE"
	JudicialStatusAcordo               JudicialStatus = "ACORDO"
	JudicialStatusSentencaProcedente   JudicialStatus = "SENTENCA_PROCEDENTE"
	JudicialStatusSentencaImprocedente JudicialStatus = "SENTENCA_IMPROCEDENTE"
	JudicialStatusArquivado            JudicialStatus = "ARQUIVADO"
)

// ValidJudicialStatus reporta se s é um JudicialStatus reconhecido.
func ValidJudicialStatus(s JudicialStatus) bool {
	switch s {
	case JudicialStatusEmTramite, JudicialStatusAcordo,
		JudicialStatusSentencaProcedente, JudicialStatusSentencaImprocedente,
		JudicialStatusArquivado:
		return true
	}
	return false
}

// Lawyer — advogado responsável pela ação de cobrança.
type Lawyer struct {
	Name  string `json:"name" bson:"name"`
	OAB   string `json:"oab,omitempty" bson:"oab,omitempty"`
	Email string `json:"email,omitempty" bson:"email,omitempty"`
	Phone string `json:"phone,omitempty" bson:"phone,omitempty"`
}

// JudicialProcess — metadados do processo judicial aberto quando a
// cobrança escala para JUDICIAL (#448). Relação 1:1 com a Collection;
// embutido no metadata JSONB, sem tabela própria — consistente com o
// padrão de persistência de financial.collections.
type JudicialProcess struct {
	// CaseNumber — número único do processo no padrão CNJ
	// (NNNNNNN-DD.AAAA.J.TR.OOOO). Validar com ValidateCNJ.
	CaseNumber  string         `json:"case_number" bson:"case_number"`
	Court       string         `json:"court" bson:"court"` // vara / comarca
	Lawyer      Lawyer         `json:"lawyer" bson:"lawyer"`
	ClaimValue  float64        `json:"claim_value" bson:"claim_value"` // valor da causa
	Status      JudicialStatus `json:"status" bson:"status"`
	NextHearing *time.Time     `json:"next_hearing,omitempty" bson:"next_hearing,omitempty"`
	Notes       string         `json:"notes,omitempty" bson:"notes,omitempty"`
	CreatedAt   time.Time      `json:"created_at" bson:"created_at"`
	UpdatedAt   time.Time      `json:"updated_at" bson:"updated_at"`
}

var cnjPattern = regexp.MustCompile(`^\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}$`)

// ValidateCNJ confere se s é um número de processo no formato unificado
// do CNJ. Aceita tanto a forma com máscara (NNNNNNN-DD.AAAA.J.TR.OOOO)
// quanto 20 dígitos sem máscara — em ambos os casos o número tem
// exatamente 20 dígitos (Resolução CNJ 65/2008).
func ValidateCNJ(s string) bool {
	s = strings.TrimSpace(s)
	if cnjPattern.MatchString(s) {
		return true
	}
	// Sem máscara: exatamente 20 dígitos, nada mais.
	digits := 0
	for _, r := range s {
		if r < '0' || r > '9' {
			return false
		}
		digits++
	}
	return digits == 20
}

// ── Acionamento de Garantia (#447) ──

// GuaranteeType — modalidade da garantia locatícia acionada.
type GuaranteeType string

const (
	GuaranteeTypeSeguroFianca GuaranteeType = "SEGURO_FIANCA"
	GuaranteeTypeFiador       GuaranteeType = "FIADOR"
	GuaranteeTypeCaucao       GuaranteeType = "CAUCAO"
)

// ValidGuaranteeType reporta se t é uma modalidade de garantia conhecida.
func ValidGuaranteeType(t GuaranteeType) bool {
	switch t {
	case GuaranteeTypeSeguroFianca, GuaranteeTypeFiador, GuaranteeTypeCaucao:
		return true
	}
	return false
}

// GuaranteeActivationStatus — estágio do acionamento da garantia.
type GuaranteeActivationStatus string

const (
	GuaranteeStatusRequested GuaranteeActivationStatus = "REQUESTED" // acionamento aberto
	GuaranteeStatusAccepted  GuaranteeActivationStatus = "ACCEPTED"  // garantidor aceitou
	GuaranteeStatusRejected  GuaranteeActivationStatus = "REJECTED"  // acionamento recusado
	GuaranteeStatusPaid      GuaranteeActivationStatus = "PAID"      // valor recuperado
	GuaranteeStatusCancelled GuaranteeActivationStatus = "CANCELLED" // acionamento cancelado
)

// ValidGuaranteeActivationStatus reporta se s é um status reconhecido.
func ValidGuaranteeActivationStatus(s GuaranteeActivationStatus) bool {
	switch s {
	case GuaranteeStatusRequested, GuaranteeStatusAccepted, GuaranteeStatusRejected,
		GuaranteeStatusPaid, GuaranteeStatusCancelled:
		return true
	}
	return false
}

// IsTerminal reporta se o acionamento chegou a um estado final — não há
// mais transições de status esperadas.
func (s GuaranteeActivationStatus) IsTerminal() bool {
	switch s {
	case GuaranteeStatusAccepted, GuaranteeStatusRejected, GuaranteeStatusPaid, GuaranteeStatusCancelled:
		return true
	}
	return false
}

// GuaranteeActivation — registro do acionamento da garantia locatícia,
// disparado quando a inadimplência ultrapassa o limite (#447). Relação
// 1:1 com a Collection; embutido no metadata JSONB, sem tabela própria.
type GuaranteeActivation struct {
	Type   GuaranteeType             `json:"type" bson:"type"`
	Amount float64                   `json:"amount" bson:"amount"` // valor acionado
	Reason string                    `json:"reason,omitempty" bson:"reason,omitempty"`
	Status GuaranteeActivationStatus `json:"status" bson:"status"`
	// InsurerName / InsurerProtocol / InsurerResponse — preenchidos
	// quando a garantia é Seguro Fiança (o adaptador da seguradora
	// responde com protocolo). Para Fiador/Caução ficam vazios.
	InsurerName     string     `json:"insurer_name,omitempty" bson:"insurer_name,omitempty"`
	InsurerProtocol string     `json:"insurer_protocol,omitempty" bson:"insurer_protocol,omitempty"`
	InsurerResponse string     `json:"insurer_response,omitempty" bson:"insurer_response,omitempty"`
	RequestedAt     time.Time  `json:"requested_at" bson:"requested_at"`
	ResolvedAt      *time.Time `json:"resolved_at,omitempty" bson:"resolved_at,omitempty"`
	UpdatedAt       time.Time  `json:"updated_at" bson:"updated_at"`
}
