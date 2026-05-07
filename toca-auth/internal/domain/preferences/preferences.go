package preferences

type ViewPreference struct {
	ViewMode string                 `json:"view_mode,omitempty" bson:"view_mode,omitempty"`
	SortBy   string                 `json:"sort_by,omitempty" bson:"sort_by,omitempty"`
	Filters  map[string]interface{} `json:"filters,omitempty" bson:"filters,omitempty"`
}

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
