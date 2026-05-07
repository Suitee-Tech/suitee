package preferences

// ViewPreference holds free-form per-scope view state set by the UI (e.g. selected
// view mode, filter values, sort key). The shape is intentionally untyped because
// each scope (leads, esteira, calendar, ...) owns its own keys.
type ViewPreference map[string]interface{}

type UserPreferences struct {
	ID               string                    `json:"id" bson:"-"`
	AccountID        string                    `json:"account_id" bson:"account_id"`
	Language         string                    `json:"language" bson:"language"`
	Timezone         string                    `json:"timezone" bson:"timezone"`
	DateFormat       string                    `json:"date_format" bson:"date_format"`
	SessionTimeout   int                       `json:"session_timeout" bson:"session_timeout"`
	TwoFactorEnabled bool                      `json:"two_factor_enabled" bson:"two_factor_enabled"`
	FocusMode        bool                      `json:"focus_mode" bson:"focus_mode"`
	LastCompanyID    string                    `json:"last_company_id,omitempty" bson:"last_company_id,omitempty"`
	ViewPreferences  map[string]ViewPreference `json:"view_preferences,omitempty" bson:"view_preferences,omitempty"`
}
