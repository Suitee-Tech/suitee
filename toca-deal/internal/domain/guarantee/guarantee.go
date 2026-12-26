package guarantee

import (
	"context"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"
)

// Operational rental guarantee modalities exposed in the UI and REST API.
type Type string

const (
	TypeCaucao               Type = "CAUCAO"
	TypeFiador               Type = "FIADOR"
	TypeSeguroFianca         Type = "SEGURO_FIANCA"
	TypeTituloCapitalizacao  Type = "TITULO_CAPITALIZACAO"
	TypeGarantiaDigital      Type = "GARANTIA_DIGITAL"
	TypeCartaFiancaBancaria  Type = "CARTA_FIANCA_BANCARIA"
	TypeCessaoFiduciaria     Type = "CESSAO_FIDUCIARIA"
	TypeSemGarantia          Type = "SEM_GARANTIA"
)

var AllTypes = []Type{
	TypeCaucao,
	TypeFiador,
	TypeSeguroFianca,
	TypeTituloCapitalizacao,
	TypeGarantiaDigital,
	TypeCartaFiancaBancaria,
	TypeCessaoFiduciaria,
	TypeSemGarantia,
}

func ValidType(t Type) bool {
	for _, candidate := range AllTypes {
		if t == candidate {
			return true
		}
	}
	return false
}

// LegalCategory maps every operational modality onto the Art. 37 taxonomy of
// Lei nº 8.245/1991 (compatible with toca-financial's GuaranteeType).
type LegalCategory string

const (
	LegalCaucao             LegalCategory = "CAUCAO"
	LegalFianca             LegalCategory = "FIANCA"
	LegalSeguroFianca       LegalCategory = "SEGURO_FIANCA"
	LegalCessaoFiduciaria   LegalCategory = "CESSAO_FIDUCIARIA_FUNDO"
	LegalSemGarantia        LegalCategory = "SEM_GARANTIA"
)

func DeriveLegalCategory(t Type) LegalCategory {
	switch t {
	case TypeCaucao, TypeTituloCapitalizacao:
		return LegalCaucao
	case TypeFiador, TypeGarantiaDigital, TypeCartaFiancaBancaria:
		return LegalFianca
	case TypeSeguroFianca:
		return LegalSeguroFianca
	case TypeCessaoFiduciaria:
		return LegalCessaoFiduciaria
	case TypeSemGarantia:
		return LegalSemGarantia
	default:
		return ""
	}
}

// Subtype applies only when Type == TypeCaucao.
type Subtype string

const (
	SubtypeDinheiro   Subtype = "DINHEIRO"
	SubtypeImovel     Subtype = "IMOVEL"
	SubtypeMovel      Subtype = "MOVEL"
	SubtypeTitulosCDB Subtype = "TITULOS_CDB"
)

func ValidSubtype(s Subtype) bool {
	switch s {
	case SubtypeDinheiro, SubtypeImovel, SubtypeMovel, SubtypeTitulosCDB:
		return true
	default:
		return false
	}
}

// WorkflowStatus tracks the guarantee across pre-signature and post-signature lifecycle.
type WorkflowStatus string

const (
	StatusRascunho             WorkflowStatus = "RASCUNHO"
	StatusDocumentacaoPendente WorkflowStatus = "DOCUMENTACAO_PENDENTE"
	StatusEmValidacaoOCR       WorkflowStatus = "EM_VALIDACAO_OCR"
	StatusExigenciaDocumental  WorkflowStatus = "EXIGENCIA_DOCUMENTAL"
	StatusEmAnaliseRisco       WorkflowStatus = "EM_ANALISE_RISCO"
	StatusAprovada             WorkflowStatus = "APROVADA"
	StatusAprovadaComRessalva  WorkflowStatus = "APROVADA_COM_RESSALVA"
	StatusRecusada             WorkflowStatus = "RECUSADA"
	StatusMinutaGerada         WorkflowStatus = "MINUTA_GERADA"
	StatusAssinada             WorkflowStatus = "ASSINADA"
	StatusPendingPostSign      WorkflowStatus = "PENDING_POST_SIGN"
	StatusGarantiaAtiva        WorkflowStatus = "GARANTIA_ATIVA"
	StatusGarantiaDescoberta   WorkflowStatus = "GARANTIA_DESCOBERTA"
)

func ValidWorkflowStatus(s WorkflowStatus) bool {
	switch s {
	case StatusRascunho, StatusDocumentacaoPendente, StatusEmValidacaoOCR,
		StatusExigenciaDocumental, StatusEmAnaliseRisco, StatusAprovada,
		StatusAprovadaComRessalva, StatusRecusada, StatusMinutaGerada,
		StatusAssinada, StatusPendingPostSign, StatusGarantiaAtiva, StatusGarantiaDescoberta:
		return true
	default:
		return false
	}
}

// RequiresApprover reports statuses that mutate credit/underwriting decisions
// and require `deals:approve` or `settings:manage_rent_analysis`.
func RequiresApprover(s WorkflowStatus) bool {
	switch s {
	case StatusAprovada, StatusAprovadaComRessalva, StatusRecusada:
		return true
	default:
		return false
	}
}

var allowedTransitions = map[WorkflowStatus][]WorkflowStatus{
	StatusRascunho: {
		StatusDocumentacaoPendente, StatusEmAnaliseRisco, StatusAprovada,
	},
	StatusDocumentacaoPendente: {
		StatusEmValidacaoOCR, StatusEmAnaliseRisco, StatusExigenciaDocumental,
		StatusAprovada, StatusAprovadaComRessalva, StatusRecusada,
	},
	StatusEmValidacaoOCR: {
		StatusExigenciaDocumental, StatusEmAnaliseRisco, StatusAprovada,
		StatusAprovadaComRessalva, StatusRecusada,
	},
	StatusExigenciaDocumental: {
		StatusDocumentacaoPendente, StatusEmValidacaoOCR, StatusEmAnaliseRisco, StatusRecusada,
	},
	StatusEmAnaliseRisco: {
		StatusExigenciaDocumental, StatusAprovada, StatusAprovadaComRessalva, StatusRecusada,
	},
	StatusAprovada: {
		StatusMinutaGerada, StatusAssinada, StatusPendingPostSign, StatusGarantiaAtiva, StatusExigenciaDocumental,
	},
	StatusAprovadaComRessalva: {
		StatusMinutaGerada, StatusAssinada, StatusPendingPostSign, StatusGarantiaAtiva, StatusExigenciaDocumental, StatusRecusada,
	},
	StatusRecusada: {
		StatusEmAnaliseRisco, StatusDocumentacaoPendente,
	},
	StatusMinutaGerada: {
		StatusAssinada, StatusPendingPostSign, StatusGarantiaAtiva, StatusAprovada, StatusAprovadaComRessalva,
	},
	StatusAssinada: {
		StatusPendingPostSign, StatusGarantiaAtiva,
	},
	StatusPendingPostSign: {
		StatusGarantiaAtiva, StatusGarantiaDescoberta,
	},
	StatusGarantiaAtiva: {
		StatusGarantiaDescoberta,
	},
	StatusGarantiaDescoberta: {
		StatusGarantiaAtiva, StatusEmAnaliseRisco,
	},
}

func CanTransition(from, to WorkflowStatus) bool {
	if from == to {
		return true
	}
	for _, allowed := range allowedTransitions[from] {
		if allowed == to {
			return true
		}
	}
	return false
}

// PayoutMode controls how delinquency routes in toca-financial.
type PayoutMode string

const (
	PayoutGuaranteed   PayoutMode = "GUARANTEED_PAYOUT"
	PayoutOwnPortfolio PayoutMode = "OWN_PORTFOLIO"
)

func ValidPayoutMode(m PayoutMode) bool {
	return m == PayoutGuaranteed || m == PayoutOwnPortfolio
}

func DefaultPayoutMode(t Type) PayoutMode {
	switch t {
	case TypeSeguroFianca, TypeGarantiaDigital:
		return PayoutGuaranteed
	default:
		return PayoutOwnPortfolio
	}
}

// BillingChannel distinguishes charges collected inside the agency boleto from
// installments billed directly by a guarantor/insurer/card acquirer.
type BillingChannel string

const (
	BillingNone          BillingChannel = "NONE"
	BillingBoleto        BillingChannel = "BOLETO"
	BillingExternalCard  BillingChannel = "EXTERNAL_CARD"
	BillingInsurerDirect BillingChannel = "INSURER_DIRECT"
	BillingBankDirect    BillingChannel = "BANK_DIRECT"
)

func ValidBillingChannel(c BillingChannel) bool {
	switch c {
	case BillingNone, BillingBoleto, BillingExternalCard, BillingInsurerDirect, BillingBankDirect:
		return true
	default:
		return false
	}
}

type CommissionKind string

const (
	CommissionNone      CommissionKind = "NONE"
	CommissionUpfront   CommissionKind = "UPFRONT"
	CommissionRecurring CommissionKind = "RECURRING"
)

func ValidCommissionKind(k CommissionKind) bool {
	switch k {
	case CommissionNone, CommissionUpfront, CommissionRecurring:
		return true
	default:
		return false
	}
}

// Sentinel errors returned across repo, service, and HTTP handlers.
var (
	ErrNotFound      = errors.New("garantia locatícia não encontrada")
	ErrConflict      = errors.New("conflito de versão na garantia locatícia")
	ErrValidation    = errors.New("dados da garantia locatícia inválidos")
	ErrTransition    = errors.New("transição de status da garantia não permitida")
	ErrArt37         = errors.New("violação da unicidade de garantia (Art. 37 da Lei 8.245/1991)")
	ErrCapExceeded   = errors.New("caução em dinheiro não pode exceder 3 meses de aluguel puro (Art. 38, § 2º)")
	ErrNotAllowed    = errors.New("modalidade de garantia não habilitada para este negócio")
	ErrForbiddenStep = errors.New("permissão insuficiente para decidir aprovação/recusa de garantia")
)

const (
	GenericRejectionPortalMessage = "A proposta não atendeu aos critérios da política de crédito vigente. Entre em contato com o corretor para avaliar alternativas de garantia."
	DefaultIncomeMultiple         = 3.0
	DefaultOCRThreshold           = 0.85
	DefaultDocMaxAgeDays          = 90
	DefaultMatriculaMaxAgeDays    = 30
)

// ProviderBinding references an adapter code and an optional Secrets Manager
// reference name/ARN (never raw API keys).
type ProviderBinding struct {
	Code      string `json:"code"`
	SecretRef string `json:"secret_ref,omitempty"`
}

// Policy defines tenant-level rules governing rental guarantees.
type Policy struct {
	EnabledTypes                 []Type                     `json:"enabled_types"`
	DefaultIncomeMultiple        float64                    `json:"default_income_multiple"`
	OCRConfidenceThreshold       float64                    `json:"ocr_confidence_threshold"`
	DocMaxAgeDays                int                        `json:"doc_max_age_days"`
	MatriculaMaxAgeDays          int                        `json:"matricula_max_age_days"`
	RenewalAlertDays             []int                      `json:"renewal_alert_days"`
	BlockSignatureWithout        bool                       `json:"block_signature_without_guarantee"`
	RequireActiveForKeys         bool                       `json:"require_active_for_keys"`
	AllowPendingPostSignKeys     []string                   `json:"allow_pending_post_sign_types"`
	GuaranteedPayoutTriggerDays  int                        `json:"guaranteed_payout_trigger_days"`
	IncludeCommissionInRoyalties bool                       `json:"include_commission_in_royalties"`
	ProviderBindings             map[Type]ProviderBinding   `json:"provider_bindings,omitempty"`
	BureauBinding                ProviderBinding            `json:"bureau_binding,omitempty"`
}

func DefaultPolicy() Policy {
	return Policy{
		EnabledTypes:             append([]Type(nil), AllTypes...),
		DefaultIncomeMultiple:    DefaultIncomeMultiple,
		OCRConfidenceThreshold:   DefaultOCRThreshold,
		DocMaxAgeDays:            DefaultDocMaxAgeDays,
		MatriculaMaxAgeDays:      DefaultMatriculaMaxAgeDays,
		RenewalAlertDays:         []int{60, 30},
		BlockSignatureWithout:    true,
		RequireActiveForKeys:     true,
		AllowPendingPostSignKeys:    []string{"CAUCAO:IMOVEL", "CAUCAO:MOVEL", "SEGURO_FIANCA"},
		GuaranteedPayoutTriggerDays: 15,
		BureauBinding:               ProviderBinding{Code: "manual"},
	}
}

func (p Policy) IsTypeEnabled(t Type) bool {
	if len(p.EnabledTypes) == 0 {
		return ValidType(t)
	}
	for _, enabled := range p.EnabledTypes {
		if enabled == t {
			return true
		}
	}
	return false
}

func (p Policy) AllowsPendingPostSign(t Type, sub Subtype) bool {
	full := string(t)
	if sub != "" {
		full = string(t) + ":" + string(sub)
	}
	for _, item := range p.AllowPendingPostSignKeys {
		if item == full || item == string(t) {
			return true
		}
	}
	return false
}

// Guarantee is the persistent row in deal.deal_guarantees.
type Guarantee struct {
	ID                      string         `json:"id"`
	TenantID                string         `json:"tenant_id"`
	DealID                  string         `json:"deal_id"`
	ContractID              string         `json:"contract_id,omitempty"`
	IsActive                bool           `json:"is_active"`
	Type                    Type           `json:"type"`
	LegalCategory           LegalCategory  `json:"legal_category"`
	Subtype                 Subtype        `json:"subtype,omitempty"`
	WorkflowStatus          WorkflowStatus `json:"workflow_status"`
	PayoutMode              PayoutMode     `json:"payout_mode"`
	ProviderCode            string         `json:"provider_code"`
	ProviderRef             string         `json:"provider_ref,omitempty"`
	BureauCode              string         `json:"bureau_code"`
	BureauRef               string         `json:"bureau_ref,omitempty"`
	PolicyOrRef             string         `json:"policy_or_ref,omitempty"`
	TotalAmountCents        int64          `json:"total_amount_cents,omitempty"`
	Installments            int            `json:"installments,omitempty"`
	InstallmentCents        int64          `json:"installment_cents,omitempty"`
	ChargeMonthly           bool           `json:"charge_monthly"`
	BillingChannel          BillingChannel `json:"billing_channel"`
	ValidFrom               string         `json:"valid_from,omitempty"`
	ValidUntil              string         `json:"valid_until,omitempty"`
	BaseRentCents           int64          `json:"base_rent_cents,omitempty"`
	CondominiumCents        int64          `json:"condominium_cents,omitempty"`
	IPTUMonthlyCents        int64          `json:"iptu_monthly_cents,omitempty"`
	FireInsuranceCents      int64          `json:"fire_insurance_cents,omitempty"`
	PackageCents            int64          `json:"package_cents,omitempty"`
	TenantTotalMonthlyCents int64          `json:"tenant_total_monthly_cents,omitempty"`
	MoveInCents             int64          `json:"move_in_cents,omitempty"`
	VerifiedIncomeCents     int64          `json:"verified_income_cents,omitempty"`
	IncomeMultiple          float64        `json:"income_multiple,omitempty"`
	CommissionKind          CommissionKind `json:"commission_kind"`
	CommissionCents         int64          `json:"commission_cents,omitempty"`
	RejectionInternal       string         `json:"rejection_internal,omitempty"`
	RestrictionNote         string         `json:"restriction_note,omitempty"`
	Coverages               []string       `json:"coverages,omitempty"`
	Details                 map[string]any `json:"details,omitempty"`
	ProviderState           map[string]any `json:"provider_state,omitempty"`
	InactivatedAt           *time.Time     `json:"inactivated_at,omitempty"`
	InactivatedReason       string         `json:"inactivated_reason,omitempty"`
	ActivatedAt             *time.Time     `json:"activated_at,omitempty"`
	Version                 int            `json:"version"`
	CreatedBy               string         `json:"created_by,omitempty"`
	CreatedAt               time.Time      `json:"created_at"`
	UpdatedAt               time.Time      `json:"updated_at"`
}

// Snapshot is the immutable projection embedded in deal.contracts.metadata->'guarantee'.
type Snapshot struct {
	ID                      string         `json:"id"`
	Type                    Type           `json:"type"`
	LegalCategory           LegalCategory  `json:"legal_category"`
	Subtype                 Subtype        `json:"subtype,omitempty"`
	WorkflowStatus          WorkflowStatus `json:"workflow_status"`
	PayoutMode              PayoutMode     `json:"payout_mode"`
	ProviderCode            string         `json:"provider_code,omitempty"`
	ProviderName            string         `json:"provider_name,omitempty"`
	PolicyOrRef             string         `json:"policy_or_ref,omitempty"`
	TotalAmountCents        int64          `json:"total_amount_cents,omitempty"`
	Installments            int            `json:"installments,omitempty"`
	InstallmentCents        int64          `json:"installment_cents,omitempty"`
	ChargeMonthly           bool           `json:"charge_monthly,omitempty"`
	BillingChannel          BillingChannel `json:"billing_channel,omitempty"`
	ValidFrom               string         `json:"valid_from,omitempty"`
	ValidUntil              string         `json:"valid_until,omitempty"`
	BaseRentCents           int64          `json:"base_rent_cents,omitempty"`
	CondominiumCents        int64          `json:"condominium_cents,omitempty"`
	IPTUMonthlyCents        int64          `json:"iptu_monthly_cents,omitempty"`
	FireInsuranceCents      int64          `json:"fire_insurance_cents,omitempty"`
	PackageCents            int64          `json:"package_cents,omitempty"`
	TenantTotalMonthlyCents int64          `json:"tenant_total_monthly_cents,omitempty"`
	MoveInCents             int64          `json:"move_in_cents,omitempty"`
	CommissionKind          CommissionKind `json:"commission_kind,omitempty"`
	CommissionCents         int64          `json:"commission_cents,omitempty"`
	Coverages               []string       `json:"coverages,omitempty"`
	Details                 map[string]any `json:"details,omitempty"`
}

func (g *Guarantee) ToSnapshot() *Snapshot {
	if g == nil {
		return nil
	}
	provName, _ := g.Details["provider_name"].(string)
	var covs []string
	if len(g.Coverages) > 0 {
		covs = append([]string(nil), g.Coverages...)
	}
	var details map[string]any
	if len(g.Details) > 0 {
		details = make(map[string]any, len(g.Details))
		for k, v := range g.Details {
			details[k] = v
		}
	}
	return &Snapshot{
		ID:                      g.ID,
		Type:                    g.Type,
		LegalCategory:           g.LegalCategory,
		Subtype:                 g.Subtype,
		WorkflowStatus:          g.WorkflowStatus,
		PayoutMode:              g.PayoutMode,
		ProviderCode:            g.ProviderCode,
		ProviderName:            provName,
		PolicyOrRef:             g.PolicyOrRef,
		TotalAmountCents:        g.TotalAmountCents,
		Installments:            g.Installments,
		InstallmentCents:        g.InstallmentCents,
		ChargeMonthly:           g.ChargeMonthly,
		BillingChannel:          g.BillingChannel,
		ValidFrom:               g.ValidFrom,
		ValidUntil:              g.ValidUntil,
		BaseRentCents:           g.BaseRentCents,
		CondominiumCents:        g.CondominiumCents,
		IPTUMonthlyCents:        g.IPTUMonthlyCents,
		FireInsuranceCents:      g.FireInsuranceCents,
		PackageCents:            g.PackageCents,
		TenantTotalMonthlyCents: g.TenantTotalMonthlyCents,
		MoveInCents:             g.MoveInCents,
		CommissionKind:          g.CommissionKind,
		CommissionCents:         g.CommissionCents,
		Coverages:               covs,
		Details:                 details,
	}
}

// PortalView is the ONLY projection allowed on /api/v1/client-portal/*.
// It strictly omits RejectionInternal, BureauCode, BureauRef, and ProviderState.
type PortalView struct {
	ID                      string         `json:"id"`
	Type                    Type           `json:"type"`
	Label                   string         `json:"label"`
	LegalCategory           LegalCategory  `json:"legal_category"`
	Subtype                 Subtype        `json:"subtype,omitempty"`
	WorkflowStatus          WorkflowStatus `json:"workflow_status"`
	StatusLabel             string         `json:"status_label"`
	ProviderName            string         `json:"provider_name,omitempty"`
	TotalAmountCents        int64          `json:"total_amount_cents,omitempty"`
	Installments            int            `json:"installments,omitempty"`
	InstallmentCents        int64          `json:"installment_cents,omitempty"`
	BillingChannel          BillingChannel `json:"billing_channel,omitempty"`
	BaseRentCents           int64          `json:"base_rent_cents,omitempty"`
	PackageCents            int64          `json:"package_cents,omitempty"`
	TenantTotalMonthlyCents int64          `json:"tenant_total_monthly_cents,omitempty"`
	MoveInCents             int64          `json:"move_in_cents,omitempty"`
	ValidFrom               string         `json:"valid_from,omitempty"`
	ValidUntil              string         `json:"valid_until,omitempty"`
	RestrictionNote         string         `json:"restriction_note,omitempty"`
	PublicMessage           string         `json:"public_message,omitempty"`
}

func (g *Guarantee) ToPortalView() *PortalView {
	if g == nil {
		return nil
	}
	provName, _ := g.Details["provider_name"].(string)
	publicMsg := ""
	switch g.WorkflowStatus {
	case StatusRecusada:
		publicMsg = GenericRejectionPortalMessage
	case StatusPendingPostSign:
		publicMsg = "Contrato assinado. Aguardando confirmação final da garantia para liberação das chaves."
	case StatusGarantiaDescoberta:
		publicMsg = "A vigência da garantia precisa ser renovada. Fale com a imobiliária."
	}
	return &PortalView{
		ID:                      g.ID,
		Type:                    g.Type,
		Label:                   TypeLabel(g.Type, g.Subtype),
		LegalCategory:           g.LegalCategory,
		Subtype:                 g.Subtype,
		WorkflowStatus:          g.WorkflowStatus,
		StatusLabel:             StatusLabel(g.WorkflowStatus),
		ProviderName:            provName,
		TotalAmountCents:        g.TotalAmountCents,
		Installments:            g.Installments,
		InstallmentCents:        g.InstallmentCents,
		BillingChannel:          g.BillingChannel,
		BaseRentCents:           g.BaseRentCents,
		PackageCents:            g.PackageCents,
		TenantTotalMonthlyCents: g.TenantTotalMonthlyCents,
		MoveInCents:             g.MoveInCents,
		ValidFrom:               g.ValidFrom,
		ValidUntil:              g.ValidUntil,
		RestrictionNote:         g.RestrictionNote,
		PublicMessage:           publicMsg,
	}
}

func TypeLabel(t Type, sub Subtype) string {
	switch t {
	case TypeCaucao:
		switch sub {
		case SubtypeDinheiro:
			return "Caução em dinheiro"
		case SubtypeImovel:
			return "Caução de bem imóvel"
		case SubtypeMovel:
			return "Caução de bem móvel"
		case SubtypeTitulosCDB:
			return "Caução em títulos / CDB"
		default:
			return "Caução"
		}
	case TypeFiador:
		return "Fiador"
	case TypeSeguroFianca:
		return "Seguro-fiança locatícia"
	case TypeTituloCapitalizacao:
		return "Título de capitalização"
	case TypeGarantiaDigital:
		return "Garantia digital (fiança onerosa)"
	case TypeCartaFiancaBancaria:
		return "Carta fiança bancária"
	case TypeCessaoFiduciaria:
		return "Cessão fiduciária de quotas de fundo"
	case TypeSemGarantia:
		return "Sem garantia (Art. 42)"
	default:
		return string(t)
	}
}

func StatusLabel(s WorkflowStatus) string {
	switch s {
	case StatusRascunho:
		return "Rascunho"
	case StatusDocumentacaoPendente:
		return "Documentação pendente"
	case StatusEmValidacaoOCR:
		return "Em validação documental"
	case StatusExigenciaDocumental:
		return "Exigência documental"
	case StatusEmAnaliseRisco:
		return "Em análise"
	case StatusAprovada:
		return "Aprovada"
	case StatusAprovadaComRessalva:
		return "Aprovada com ressalva"
	case StatusRecusada:
		return "Não aprovada"
	case StatusMinutaGerada:
		return "Minuta gerada"
	case StatusAssinada:
		return "Contrato assinado"
	case StatusPendingPostSign:
		return "Pendente pós-assinatura"
	case StatusGarantiaAtiva:
		return "Garantia ativa"
	case StatusGarantiaDescoberta:
		return "Garantia descoberta"
	default:
		return string(s)
	}
}

// ComputePricingSnapshot calculates the 4 distinct rental price layers.
// Callers MUST pass base_rent_cents derived from Deal.Value (pure rent).
func (g *Guarantee) ComputePricingSnapshot() {
	g.PackageCents = g.BaseRentCents + g.CondominiumCents + g.IPTUMonthlyCents

	monthlyGuaranteeInBoleto := int64(0)
	if g.BillingChannel == BillingBoleto && g.InstallmentCents > 0 {
		monthlyGuaranteeInBoleto = g.InstallmentCents
	}
	g.TenantTotalMonthlyCents = g.PackageCents + g.FireInsuranceCents + monthlyGuaranteeInBoleto

	switch g.Type {
	case TypeCaucao:
		if g.Subtype == SubtypeDinheiro {
			g.MoveInCents = g.TotalAmountCents
		} else {
			g.MoveInCents = 0
		}
	case TypeTituloCapitalizacao:
		g.MoveInCents = g.TotalAmountCents
	case TypeSeguroFianca, TypeGarantiaDigital:
		if g.InstallmentCents > 0 {
			g.MoveInCents = g.InstallmentCents
		} else {
			g.MoveInCents = g.TotalAmountCents
		}
	case TypeSemGarantia:
		// Art. 42: advance payment of the first rent month is legally permitted.
		if g.Details != nil {
			if adv, ok := g.Details["advance_payment_art42"].(bool); ok && adv {
				g.MoveInCents = g.BaseRentCents
				return
			}
		}
		g.MoveInCents = 0
	default:
		g.MoveInCents = 0
	}
}

// ValidateSelection checks Art. 37/38 invariants and input consistency.
func ValidateSelection(g *Guarantee, baseRentCents int64) error {
	if g == nil {
		return fmt.Errorf("%w: garantia obrigatória", ErrValidation)
	}
	if !ValidType(g.Type) {
		return fmt.Errorf("%w: tipo %q inválido", ErrValidation, g.Type)
	}
	if g.Type == TypeCaucao {
		if !ValidSubtype(g.Subtype) {
			return fmt.Errorf("%w: subtipo obrigatório para CAUCAO (DINHEIRO, IMOVEL, MOVEL ou TITULOS_CDB)", ErrValidation)
		}
	} else if g.Subtype != "" {
		return fmt.Errorf("%w: subtipo só é permitido para CAUCAO", ErrValidation)
	}
	if g.TotalAmountCents < 0 || g.InstallmentCents < 0 || g.Installments < 0 || g.CommissionCents < 0 {
		return fmt.Errorf("%w: valores monetários e parcelas não podem ser negativos", ErrValidation)
	}
	if g.BillingChannel == "" {
		if g.ChargeMonthly && (g.Type == TypeSeguroFianca || g.Type == TypeGarantiaDigital) {
			g.BillingChannel = BillingBoleto
		} else {
			g.BillingChannel = BillingNone
		}
	}
	if !ValidBillingChannel(g.BillingChannel) {
		return fmt.Errorf("%w: billing_channel %q inválido", ErrValidation, g.BillingChannel)
	}
	g.ChargeMonthly = g.BillingChannel == BillingBoleto
	if g.CommissionKind == "" {
		g.CommissionKind = CommissionNone
	}
	if !ValidCommissionKind(g.CommissionKind) {
		return fmt.Errorf("%w: commission_kind %q inválido", ErrValidation, g.CommissionKind)
	}
	if g.PayoutMode == "" {
		g.PayoutMode = DefaultPayoutMode(g.Type)
	}
	if !ValidPayoutMode(g.PayoutMode) {
		return fmt.Errorf("%w: payout_mode %q inválido", ErrValidation, g.PayoutMode)
	}
	g.LegalCategory = DeriveLegalCategory(g.Type)

	// Art. 38, § 2º: cash deposit cannot exceed 3x pure rent (NOT rental package).
	if g.Type == TypeCaucao && g.Subtype == SubtypeDinheiro && baseRentCents > 0 {
		maxDeposit := baseRentCents * 3
		if g.TotalAmountCents > maxDeposit {
			return fmt.Errorf("%w: limite R$ %.2f (3x aluguel puro)", ErrCapExceeded, float64(maxDeposit)/100)
		}
	}

	if g.ValidFrom != "" {
		if _, err := time.Parse("2006-01-02", g.ValidFrom); err != nil {
			return fmt.Errorf("%w: valid_from deve usar YYYY-MM-DD", ErrValidation)
		}
	}
	if g.ValidUntil != "" {
		until, err := time.Parse("2006-01-02", g.ValidUntil)
		if err != nil {
			return fmt.Errorf("%w: valid_until deve usar YYYY-MM-DD", ErrValidation)
		}
		if g.ValidFrom != "" {
			from, _ := time.Parse("2006-01-02", g.ValidFrom)
			if until.Before(from) {
				return fmt.Errorf("%w: valid_until não pode ser anterior a valid_from", ErrValidation)
			}
		}
	}
	return nil
}

// SecurityDepositAmount returns the BRL amount to sync onto contract.SecurityDeposit.
// Returns 0 for every non-cash-deposit modality so switching guarantees clears legacy deposit.
func (g *Guarantee) SecurityDepositAmount() float64 {
	if g == nil || g.Type != TypeCaucao || g.Subtype != SubtypeDinheiro || g.TotalAmountCents <= 0 {
		return 0
	}
	return math.Round(float64(g.TotalAmountCents)) / 100
}

// Warnings returns non-blocking legal/operational advisories for the Esteira UI.
func (g *Guarantee) Warnings() []string {
	if g == nil {
		return nil
	}
	var out []string
	switch g.Type {
	case TypeCaucao:
		if g.Subtype == SubtypeDinheiro {
			out = append(out, "Caução em dinheiro deve ser depositada em poupança vinculada com rendimentos ao locatário (Art. 38, § 2º). Limite de 3x o aluguel puro.")
		}
		if g.Subtype == SubtypeImovel {
			out = append(out, "Atenção (STJ): imóvel único declarado como bem de família é impenhorável na caução imobiliária. A caução deve ser averbada na matrícula (Art. 38, § 1º).")
		}
		if g.Subtype == SubtypeMovel {
			out = append(out, "Caução de bem móvel deve ser registrada no Cartório de Títulos e Documentos (Art. 38, § 1º).")
		}
		if g.Subtype == SubtypeTitulosCDB {
			out = append(out, "Títulos e ações devem ser substituídos em até 30 dias em caso de liquidação/falência da emissora (Art. 38, § 3º).")
		}
	case TypeFiador:
		out = append(out, "Verifique estado civil e regime de bens do fiador PF: exceto na separação convencional, a falta de outorga conjugal invalida toda a fiança (Art. 1.647, III CC; Súmula 332 STJ).")
	case TypeSeguroFianca, TypeGarantiaDigital:
		out = append(out, "Seguro-incêndio é encargo legal separado (Art. 22, VIII) e coexiste com esta garantia sem violar o Art. 37.")
		if g.ValidUntil == "" {
			out = append(out, "Defina a data de vencimento (valid_until) para ativar os alertas de renovação D-60 e D-30.")
		}
	case TypeSemGarantia:
		out = append(out, "Sem garantia: é permitido cobrar aluguel antecipado até o 6º dia útil do mês vincendo (Art. 42) e requerer despejo liminar em 15 dias mediante caução de 3 meses pelo locador (Art. 59, § 1º, IX).")
	}
	if g.VerifiedIncomeCents > 0 && g.PackageCents > 0 && g.IncomeMultiple > 0 {
		required := int64(math.Round(float64(g.PackageCents) * g.IncomeMultiple))
		if g.VerifiedIncomeCents < required {
			out = append(out, fmt.Sprintf("Renda comprovada (R$ %.2f) abaixo do corte de %.1fx do pacote (R$ %.2f). Avalie adicionar co-locatário ou trocar para seguro-fiança/garantia digital.",
				float64(g.VerifiedIncomeCents)/100, g.IncomeMultiple, float64(required)/100))
		}
	}
	return out
}

// IsReadyForSignature reports whether the workflow state permits signature dispatch.
func IsReadyForSignature(g *Guarantee, policy Policy) bool {
	if g == nil {
		return false
	}
	switch g.WorkflowStatus {
	case StatusAprovada, StatusAprovadaComRessalva, StatusMinutaGerada, StatusPendingPostSign, StatusGarantiaAtiva:
		return true
	case StatusRascunho, StatusDocumentacaoPendente, StatusEmValidacaoOCR, StatusEmAnaliseRisco, StatusExigenciaDocumental:
		return policy.AllowsPendingPostSign(g.Type, g.Subtype) && g.WorkflowStatus != StatusExigenciaDocumental
	default:
		return false
	}
}

// ValidateSignatoryConsistency enforces Art. 37 exclusivity between the active
// guarantee and the contract signatories (RoleFiador).
func ValidateSignatoryConsistency(g *Guarantee, hasFiador bool, explicitDeposit float64) error {
	if g == nil {
		return nil
	}
	if g.Type == TypeFiador && !hasFiador {
		return fmt.Errorf("%w: garantia FIADOR exige ao menos um signatário com papel fiador", ErrArt37)
	}
	if g.Type != TypeFiador && hasFiador {
		return fmt.Errorf("%w: signatário fiador não pode coexistir com a garantia %s", ErrArt37, g.Type)
	}
	isCashDeposit := g.Type == TypeCaucao && g.Subtype == SubtypeDinheiro
	if !isCashDeposit && explicitDeposit > 0.009 {
		return fmt.Errorf("%w: caução em dinheiro (security_deposit) não pode coexistir com %s", ErrArt37, TypeLabel(g.Type, g.Subtype))
	}
	return nil
}

// Repository persists rental guarantees with Art. 37 uniqueness and optimistic locking.
type Repository interface {
	GetActiveByDeal(ctx context.Context, tenantID, dealID string) (*Guarantee, error)
	GetActiveByDealService(ctx context.Context, tenantID, dealID string) (*Guarantee, error)
	GetActiveByContract(ctx context.Context, tenantID, contractID string) (*Guarantee, error)
	ListHistoryByDeal(ctx context.Context, tenantID, dealID string) ([]*Guarantee, error)
	ReplaceActive(ctx context.Context, g *Guarantee, inactiveReason string) error
	UpdateActive(ctx context.Context, g *Guarantee, expectedVersion int) error
	BindContract(ctx context.Context, tenantID, guaranteeID, contractID string, newStatus WorkflowStatus) error
	RepointContract(ctx context.Context, tenantID, guaranteeID, newContractID string) error
	SupersedeForContract(ctx context.Context, tenantID, contractID, reason string) error
	ListExpiringService(ctx context.Context, maxValidUntil, afterValidUntil, afterID string, limit int) ([]*Guarantee, error)
	UpdateExpiryStateService(ctx context.Context, g *Guarantee, expectedVersion int) error
}

// NormalizeCode sanitizes provider/bureau adapter keys.
func NormalizeCode(code string) string {
	c := strings.ToLower(strings.TrimSpace(code))
	if c == "" {
		return "manual"
	}
	return c
}
