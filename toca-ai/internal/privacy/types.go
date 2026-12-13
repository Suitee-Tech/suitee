package privacy

import (
	"time"

	"github.com/oginoino/toca/pkg/pii"
)

// Tier defines how a given PII category is exposed across LLM, storage, and UI.
type Tier string

const (
	// TierAlwaysMasked covers CPF, CNPJ, RG/CNH, banking/PIX, income, score,
	// birth dates, personal addresses, documents, and secrets. Never revealed in chat.
	TierAlwaysMasked Tier = "always_masked"
	// TierRevealable covers phone and email: masked by default everywhere, with
	// audited one-click reveal for authorized users tied to an active session vault.
	TierRevealable Tier = "revealable"
	// TierOperationalName covers person names: tokenized before external LLM calls,
	// masked in DB history/previews/logs/localStorage, optionally hydrated in live
	// authorized operational responses.
	TierOperationalName Tier = "operational_name"
)

const (
	TokenPrefix    = "«PII:"
	TokenSuffix    = "»"
	DefaultTTL     = 60 * time.Minute
	RevealLimit    = 10
	RevealWindow   = 1 * time.Minute
	maxTokensPerID = 10000
)

// Scope binds every vault lookup and rate limit check to an authenticated tenant,
// account, and conversation.
type Scope struct {
	TenantID       string
	AccountID      string
	ConversationID string
}

// VaultEntry stores the bidirectional mapping for a single minted session token.
type VaultEntry struct {
	Token        string   `json:"token"`
	Kind         pii.Kind `json:"kind"`
	Tier         Tier     `json:"tier"`
	Raw          string   `json:"raw"`
	Masked       string   `json:"masked"`
	TargetEntity string   `json:"target_entity,omitempty"`
	TargetID     string   `json:"target_id,omitempty"`
}

// RevealableToken exposes only non-sensitive metadata for revealable fields
// so the frontend can attach audited one-click reveal controls without receiving
// raw values upfront.
type RevealableToken struct {
	Token        string   `json:"token"`
	Kind         pii.Kind `json:"kind"`
	Masked       string   `json:"masked"`
	TargetEntity string   `json:"target_entity,omitempty"`
	TargetID     string   `json:"target_id,omitempty"`
}

// VaultState is serialized as a single JSON document and encrypted with AES-256-GCM
// before storage in Redis.
type VaultState struct {
	Version        int64                     `json:"version,omitempty"`
	NextSeq        map[string]int            `json:"next_seq"`
	ByToken        map[string]VaultEntry     `json:"by_token"`
	ByValueKey     map[string]string         `json:"by_value_key"`
	PendingActions map[string]map[string]any `json:"pending_actions,omitempty"`

	casLoaded bool
	casEnv    string
}

func newVaultState() *VaultState {
	return &VaultState{
		NextSeq:        make(map[string]int),
		ByToken:        make(map[string]VaultEntry),
		ByValueKey:     make(map[string]string),
		PendingActions: make(map[string]map[string]any),
	}
}

// TierForKind maps each PII category to the approved governance policy.
func TierForKind(k pii.Kind) Tier {
	switch k {
	case pii.KindEmail, pii.KindPhone:
		return TierRevealable
	case pii.KindName:
		return TierOperationalName
	default:
		return TierAlwaysMasked
	}
}

func tokenLabelForKind(k pii.Kind) string {
	switch k {
	case pii.KindCPF:
		return "CPF"
	case pii.KindCNPJ:
		return "CNPJ"
	case pii.KindEmail:
		return "EMAIL"
	case pii.KindPhone:
		return "FONE"
	case pii.KindName:
		return "NOME"
	case pii.KindRG:
		return "RG"
	case pii.KindPIX:
		return "PIX"
	case pii.KindBankAccount:
		return "CONTA"
	case pii.KindBirthDate:
		return "NASC"
	case pii.KindIncome:
		return "RENDA"
	case pii.KindScore:
		return "SCORE"
	case pii.KindAddress:
		return "END"
	case pii.KindDocument:
		return "DOC"
	case pii.KindSecret:
		return "SEG"
	default:
		return "PII"
	}
}
