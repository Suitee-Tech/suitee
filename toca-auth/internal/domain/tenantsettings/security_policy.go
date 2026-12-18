package tenantsettings

import (
	"errors"
	"fmt"
	"time"
)

const SecurityPolicySchemaVersion = 1

// SecurityPolicy define as regras de autenticação e segurança do tenant
// persistidas em toca_auth.tenant_settings.metadata->'security_policy'.
type SecurityPolicy struct {
	SchemaVersion int       `json:"schema_version"`
	Revision      int64     `json:"revision"`
	Require2FA    bool      `json:"require_2fa"`
	UpdatedAt     time.Time `json:"updated_at"`
	UpdatedBy     string    `json:"updated_by,omitempty"`
	Source        string    `json:"source"`
}

func DefaultSecurityPolicy() SecurityPolicy {
	return SecurityPolicy{
		SchemaVersion: SecurityPolicySchemaVersion,
		Revision:      0,
		Require2FA:    false,
		Source:        "platform_default",
	}
}

func (p SecurityPolicy) Validate() error {
	if p.SchemaVersion != SecurityPolicySchemaVersion {
		return fmt.Errorf("unsupported security policy schema_version %d", p.SchemaVersion)
	}
	if p.Revision < 0 {
		return errors.New("security policy revision cannot be negative")
	}
	return nil
}
