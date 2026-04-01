package preferences

type UserPreferences struct {
	ID               string `json:"id" bson:"_id,omitempty"`
	AccountID        string `json:"account_id" bson:"account_id"`
	Language         string `json:"language" bson:"language"`
	Timezone         string `json:"timezone" bson:"timezone"`
	DateFormat       string `json:"date_format" bson:"date_format"`
	SessionTimeout   int    `json:"session_timeout" bson:"session_timeout"`
	TwoFactorEnabled bool   `json:"two_factor_enabled" bson:"two_factor_enabled"`
	FocusMode        bool   `json:"focus_mode" bson:"focus_mode"`
}
