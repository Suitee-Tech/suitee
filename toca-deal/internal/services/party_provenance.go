package services

import (
	"regexp"
	"strings"
	"time"

	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
)

var nonDigitsRe = regexp.MustCompile(`\D+`)

// PartyCreationOrigin carrega a origem externa do lead selecionado na criação
// do negócio ou adição da parte, junto com a lista explícita de campos digitados
// ou alterados manualmente pelo operador nesse formulário.
type PartyCreationOrigin struct {
	LeadSource   string
	ManualFields []string
}

// provenanceSourceForLead converte `Lead.Source` do CRM na proveniência inicial
// dos campos da party. Leads do site público recebem `website`; cadastros
// manuais/indicação no painel recebem `manual`; integrações externas automáticas
// (portais imobiliários, bot) não afirmam preenchimento manual sem ação humana.
func provenanceSourceForLead(leadSource string, hasOperatorActor bool) (string, bool) {
	switch strings.ToUpper(strings.TrimSpace(leadSource)) {
	case "WEBSITE", "SITE":
		return deal.ProvenanceWebsite, true
	case "MANUAL", "REFERRAL", "SOCIAL", "CAMPAIGN", "OTHER":
		return deal.ProvenanceManual, true
	case "":
		if hasOperatorActor {
			return deal.ProvenanceManual, true
		}
		return "", false
	default:
		return "", false
	}
}

func digitsOnly(raw string) string {
	return nonDigitsRe.ReplaceAllString(raw, "")
}

func normalizeBRPhoneComparable(raw string) string {
	digits := digitsOnly(raw)
	if (len(digits) == 12 || len(digits) == 13) && strings.HasPrefix(digits, "55") {
		digits = digits[2:]
	}
	return digits
}

// sameNormalizedFieldValue compara valores de campos da party ignorando apenas
// diferenças de máscara/formatação (ex.: "11928384433" == "(11) 92838-4433"),
// evitando rebaixar proveniência legítima em reenvios ou edições de outros campos.
func sameNormalizedFieldValue(fieldKey, a, b string) bool {
	ta := strings.TrimSpace(a)
	tb := strings.TrimSpace(b)
	if ta == tb {
		return true
	}
	switch fieldKey {
	case "phone":
		da := normalizeBRPhoneComparable(ta)
		db := normalizeBRPhoneComparable(tb)
		return da != "" && da == db
	case "document":
		da := digitsOnly(ta)
		db := digitsOnly(tb)
		return da != "" && da == db
	case "email":
		return strings.EqualFold(ta, tb)
	default:
		return false
	}
}

func resolveFieldSource(key, defaultSource string, manualSet map[string]bool) (string, bool) {
	if manualSet[key] {
		return deal.ProvenanceManual, true
	}
	if defaultSource == "" {
		return "", false
	}
	return defaultSource, true
}

func stampFieldProvenanceIfMissing(p *deal.Party, key, value, source, actorID string, now time.Time) {
	if p == nil || strings.TrimSpace(value) == "" || source == "" {
		return
	}
	if p.FieldProvenance == nil {
		p.FieldProvenance = map[string]deal.FieldProvenance{}
	}
	if _, exists := p.FieldProvenance[key]; exists {
		return
	}
	prov := deal.FieldProvenance{
		Source:    source,
		UpdatedAt: now,
	}
	if source == deal.ProvenanceManual && actorID != "" {
		prov.ValidatedBy = actorID
	}
	p.FieldProvenance[key] = prov
}

// applyInitialPartyProvenance inicializa FieldProvenance nos campos já
// preenchidos ao criar o negócio ou adicionar a parte no painel.
func applyInitialPartyProvenance(p *deal.Party, origin PartyCreationOrigin, hasOperatorActor bool, actorID string, now time.Time) {
	if p == nil {
		return
	}
	defaultSource, hasDefault := provenanceSourceForLead(origin.LeadSource, hasOperatorActor)
	if !hasDefault {
		defaultSource = ""
	}
	manualSet := make(map[string]bool, len(origin.ManualFields))
	for _, field := range origin.ManualFields {
		if k := strings.TrimSpace(field); k != "" {
			manualSet[k] = true
		}
	}

	directFields := []struct {
		key string
		val string
	}{
		{"name", p.Name},
		{"email", p.Email},
		{"phone", p.Phone},
		{"document", p.Document},
		{"birth_date", p.BirthDate},
	}
	for _, item := range directFields {
		if src, ok := resolveFieldSource(item.key, defaultSource, manualSet); ok {
			stampFieldProvenanceIfMissing(p, item.key, item.val, src, actorID, now)
		}
	}
	for key, val := range p.CustomFields {
		if cleanKey := strings.TrimSpace(key); cleanKey != "" {
			if src, ok := resolveFieldSource(cleanKey, defaultSource, manualSet); ok {
				stampFieldProvenanceIfMissing(p, cleanKey, val, src, actorID, now)
			}
		}
	}
}

func copyFieldProvenance(dst, src *deal.Party, key string) {
	if dst == nil || src == nil || key == "" {
		return
	}
	if prov, ok := src.FieldProvenance[key]; ok {
		if dst.FieldProvenance == nil {
			dst.FieldProvenance = map[string]deal.FieldProvenance{}
		}
		dst.FieldProvenance[key] = prov
		return
	}
	if dst.FieldProvenance != nil {
		delete(dst.FieldProvenance, key)
	}
}

func partyFieldValueByTarget(p *deal.Party, name, target string) string {
	if p == nil {
		return ""
	}
	t := target
	if t == "" {
		t = "party." + name
	}
	switch t {
	case "party.name":
		return p.Name
	case "party.email":
		return p.Email
	case "party.phone":
		return p.Phone
	case "party.document":
		return p.Document
	case "party.birth_date":
		return p.BirthDate
	default:
		key := strings.TrimPrefix(t, "party.custom_fields.")
		if t == key {
			key = name
		}
		if key == "" || p.CustomFields == nil {
			return ""
		}
		return p.CustomFields[key]
	}
}

// canAutoApplyPartyField impede que a IA automática em background sobrescreva
// dados não-vazios já fornecidos no painel, site, portal ou validados pelo operador.
// Campos ainda vazios na parte (ou já oriundos de OCR/IA) continuam elegíveis.
func canAutoApplyPartyField(p *deal.Party, fieldName, target string) bool {
	if p == nil {
		return false
	}
	if strings.HasPrefix(target, "party.due_diligence.") {
		return true // applyDueDiligenceTargetValue já protege campos de análise preenchidos.
	}
	current := strings.TrimSpace(partyFieldValueByTarget(p, fieldName, target))
	if current == "" {
		return true
	}
	if p.FieldProvenance == nil {
		return false
	}
	prov, ok := p.FieldProvenance[fieldName]
	if !ok {
		return false
	}
	return prov.Source == deal.ProvenanceAI || prov.Source == deal.ProvenanceOCR
}
