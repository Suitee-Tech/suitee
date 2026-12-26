package tenantsettings

import (
	"errors"
	"fmt"
	"regexp"
	"slices"
	"sort"
	"strings"
	"time"
)

const (
	GuaranteePolicySchemaVersion      = 1
	DefaultGuaranteeIncomeMultiple    = 3.0
	DefaultGuaranteeOCRThreshold      = 0.85
	DefaultGuaranteeDocMaxAgeDays     = 90
	DefaultGuaranteeMatriculaMaxDays  = 30
	DefaultGuaranteedPayoutTriggerDay = 15
)

var ValidGuaranteeTypes = []string{
	"CAUCAO",
	"FIADOR",
	"SEGURO_FIANCA",
	"TITULO_CAPITALIZACAO",
	"GARANTIA_DIGITAL",
	"CARTA_FIANCA_BANCARIA",
	"CESSAO_FIDUCIARIA",
	"SEM_GARANTIA",
}

var (
	ErrGuaranteePolicyConflict = errors.New("guarantee policy revision conflict: reload and try again")
	providerCodePattern        = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,63}$`)
	secretRefPattern           = regexp.MustCompile(`^[A-Za-z0-9_/:.+=@-]{1,256}$`)
)

// GuaranteeProviderBinding references a provider adapter code and an optional
// Secrets Manager name/ARN — raw API keys must never be stored in JSONB.
type GuaranteeProviderBinding struct {
	Code      string `json:"code"`
	SecretRef string `json:"secret_ref,omitempty"`
}

// GuaranteePolicy is the versioned tenant policy consumed by toca-deal,
// toca-financial, toca-ops, and toka to govern rental guarantee rules.
type GuaranteePolicy struct {
	SchemaVersion                int                                 `json:"schema_version"`
	Revision                     int64                               `json:"revision"`
	EnabledTypes                 []string                            `json:"enabled_types"`
	DefaultIncomeMultiple        float64                             `json:"default_income_multiple"`
	OCRConfidenceThreshold       float64                             `json:"ocr_confidence_threshold"`
	DocMaxAgeDays                int                                 `json:"doc_max_age_days"`
	MatriculaMaxAgeDays          int                                 `json:"matricula_max_age_days"`
	RenewalAlertDays             []int                               `json:"renewal_alert_days"`
	BlockSignatureWithout        bool                                `json:"block_signature_without_guarantee"`
	RequireActiveForKeys         bool                                `json:"require_active_for_keys"`
	AllowPendingPostSignKeys     []string                            `json:"allow_pending_post_sign_types"`
	GuaranteedPayoutTriggerDays  int                                 `json:"guaranteed_payout_trigger_days"`
	IncludeCommissionInRoyalties bool                                `json:"include_commission_in_royalties"`
	ProviderBindings             map[string]GuaranteeProviderBinding `json:"provider_bindings,omitempty"`
	BureauBinding                GuaranteeProviderBinding            `json:"bureau_binding,omitempty"`
	UpdatedAt                    time.Time                           `json:"updated_at"`
	UpdatedBy                    string                              `json:"updated_by,omitempty"`
	Source                       string                              `json:"source"`
}

func DefaultGuaranteePolicy() GuaranteePolicy {
	return GuaranteePolicy{
		SchemaVersion:               GuaranteePolicySchemaVersion,
		Revision:                    0,
		EnabledTypes:                append([]string(nil), ValidGuaranteeTypes...),
		DefaultIncomeMultiple:       DefaultGuaranteeIncomeMultiple,
		OCRConfidenceThreshold:      DefaultGuaranteeOCRThreshold,
		DocMaxAgeDays:               DefaultGuaranteeDocMaxAgeDays,
		MatriculaMaxAgeDays:         DefaultGuaranteeMatriculaMaxDays,
		RenewalAlertDays:            []int{60, 30},
		BlockSignatureWithout:       true,
		RequireActiveForKeys:        true,
		AllowPendingPostSignKeys:    []string{"CAUCAO:IMOVEL", "CAUCAO:MOVEL", "SEGURO_FIANCA"},
		GuaranteedPayoutTriggerDays: DefaultGuaranteedPayoutTriggerDay,
		BureauBinding:               GuaranteeProviderBinding{Code: "manual"},
		Source:                      "platform_default",
	}
}

// Normalize fills empty optional slices/defaults and canonicalizes casing and
// ordering without overwriting explicit false booleans.
func (p GuaranteePolicy) Normalize() (GuaranteePolicy, error) {
	if p.SchemaVersion == 0 {
		p.SchemaVersion = GuaranteePolicySchemaVersion
	}
	if p.DefaultIncomeMultiple == 0 {
		p.DefaultIncomeMultiple = DefaultGuaranteeIncomeMultiple
	}
	if p.OCRConfidenceThreshold == 0 {
		p.OCRConfidenceThreshold = DefaultGuaranteeOCRThreshold
	}
	if p.DocMaxAgeDays == 0 {
		p.DocMaxAgeDays = DefaultGuaranteeDocMaxAgeDays
	}
	if p.MatriculaMaxAgeDays == 0 {
		p.MatriculaMaxAgeDays = DefaultGuaranteeMatriculaMaxDays
	}
	if p.GuaranteedPayoutTriggerDays == 0 {
		p.GuaranteedPayoutTriggerDays = DefaultGuaranteedPayoutTriggerDay
	}

	if len(p.EnabledTypes) == 0 {
		return GuaranteePolicy{}, errors.New("enabled_types must contain at least one guarantee type")
	}
	seenTypes := make(map[string]struct{}, len(p.EnabledTypes))
	normTypes := make([]string, 0, len(p.EnabledTypes))
	for _, raw := range p.EnabledTypes {
		t := strings.ToUpper(strings.TrimSpace(raw))
		if !slices.Contains(ValidGuaranteeTypes, t) {
			return GuaranteePolicy{}, fmt.Errorf("unsupported guarantee type %q", raw)
		}
		if _, dup := seenTypes[t]; dup {
			continue
		}
		seenTypes[t] = struct{}{}
		normTypes = append(normTypes, t)
	}
	p.EnabledTypes = normTypes

	if len(p.RenewalAlertDays) == 0 {
		p.RenewalAlertDays = []int{60, 30}
	} else {
		seenDays := make(map[int]struct{}, len(p.RenewalAlertDays))
		normDays := make([]int, 0, len(p.RenewalAlertDays))
		for _, d := range p.RenewalAlertDays {
			if d < 1 || d > 180 {
				return GuaranteePolicy{}, fmt.Errorf("renewal_alert_days value %d must be between 1 and 180", d)
			}
			if _, dup := seenDays[d]; dup {
				continue
			}
			seenDays[d] = struct{}{}
			normDays = append(normDays, d)
		}
		sort.Sort(sort.Reverse(sort.IntSlice(normDays)))
		p.RenewalAlertDays = normDays
	}

	if len(p.AllowPendingPostSignKeys) > 0 {
		seenKeys := make(map[string]struct{}, len(p.AllowPendingPostSignKeys))
		normKeys := make([]string, 0, len(p.AllowPendingPostSignKeys))
		for _, raw := range p.AllowPendingPostSignKeys {
			k := strings.ToUpper(strings.TrimSpace(raw))
			parts := strings.Split(k, ":")
			if len(parts) == 0 || len(parts) > 2 || !slices.Contains(ValidGuaranteeTypes, parts[0]) {
				return GuaranteePolicy{}, fmt.Errorf("invalid allow_pending_post_sign_types entry %q", raw)
			}
			if _, dup := seenKeys[k]; dup {
				continue
			}
			seenKeys[k] = struct{}{}
			normKeys = append(normKeys, k)
		}
		p.AllowPendingPostSignKeys = normKeys
	}

	if len(p.ProviderBindings) > 0 {
		normBindings := make(map[string]GuaranteeProviderBinding, len(p.ProviderBindings))
		for rawType, binding := range p.ProviderBindings {
			t := strings.ToUpper(strings.TrimSpace(rawType))
			if !slices.Contains(ValidGuaranteeTypes, t) {
				return GuaranteePolicy{}, fmt.Errorf("unsupported provider_bindings key %q", rawType)
			}
			nb, err := normalizeProviderBinding(binding)
			if err != nil {
				return GuaranteePolicy{}, fmt.Errorf("provider_bindings[%s]: %w", t, err)
			}
			normBindings[t] = nb
		}
		p.ProviderBindings = normBindings
	}

	if strings.TrimSpace(p.BureauBinding.Code) == "" && strings.TrimSpace(p.BureauBinding.SecretRef) == "" {
		p.BureauBinding = GuaranteeProviderBinding{Code: "manual"}
	} else {
		nb, err := normalizeProviderBinding(p.BureauBinding)
		if err != nil {
			return GuaranteePolicy{}, fmt.Errorf("bureau_binding: %w", err)
		}
		p.BureauBinding = nb
	}

	if err := p.Validate(); err != nil {
		return GuaranteePolicy{}, err
	}
	return p, nil
}

func normalizeProviderBinding(b GuaranteeProviderBinding) (GuaranteeProviderBinding, error) {
	code := strings.ToLower(strings.TrimSpace(b.Code))
	if code == "" {
		code = "manual"
	}
	if !providerCodePattern.MatchString(code) {
		return GuaranteeProviderBinding{}, fmt.Errorf("invalid provider code %q", b.Code)
	}
	ref := strings.TrimSpace(b.SecretRef)
	if ref != "" && !secretRefPattern.MatchString(ref) {
		return GuaranteeProviderBinding{}, errors.New("secret_ref must be a valid secret name or ARN without spaces")
	}
	return GuaranteeProviderBinding{Code: code, SecretRef: ref}, nil
}

func (p GuaranteePolicy) Validate() error {
	if p.SchemaVersion != GuaranteePolicySchemaVersion {
		return fmt.Errorf("unsupported guarantee policy schema_version %d", p.SchemaVersion)
	}
	if p.Revision < 0 {
		return errors.New("guarantee policy revision cannot be negative")
	}
	if len(p.EnabledTypes) == 0 {
		return errors.New("enabled_types cannot be empty")
	}
	for _, t := range p.EnabledTypes {
		if !slices.Contains(ValidGuaranteeTypes, t) {
			return fmt.Errorf("unsupported guarantee type %q", t)
		}
	}
	if p.DefaultIncomeMultiple < 1.0 || p.DefaultIncomeMultiple > 10.0 {
		return fmt.Errorf("default_income_multiple %.2f must be between 1.0 and 10.0", p.DefaultIncomeMultiple)
	}
	if p.OCRConfidenceThreshold < 0.5 || p.OCRConfidenceThreshold > 0.99 {
		return fmt.Errorf("ocr_confidence_threshold %.2f must be between 0.50 and 0.99", p.OCRConfidenceThreshold)
	}
	if p.DocMaxAgeDays < 15 || p.DocMaxAgeDays > 365 {
		return fmt.Errorf("doc_max_age_days %d must be between 15 and 365", p.DocMaxAgeDays)
	}
	if p.MatriculaMaxAgeDays < 7 || p.MatriculaMaxAgeDays > 180 {
		return fmt.Errorf("matricula_max_age_days %d must be between 7 and 180", p.MatriculaMaxAgeDays)
	}
	if p.GuaranteedPayoutTriggerDays < 1 || p.GuaranteedPayoutTriggerDays > 90 {
		return fmt.Errorf("guaranteed_payout_trigger_days %d must be between 1 and 90", p.GuaranteedPayoutTriggerDays)
	}
	for _, d := range p.RenewalAlertDays {
		if d < 1 || d > 180 {
			return fmt.Errorf("renewal_alert_days value %d must be between 1 and 180", d)
		}
	}
	return nil
}
