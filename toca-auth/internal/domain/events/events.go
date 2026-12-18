package events

type UserRegisteredEvent struct {
	Email     string `json:"email"`
	FirstName string `json:"first_name"`
	TenantID  string `json:"tenant_id"`
	AppURL    string `json:"app_url"`
}

func (e UserRegisteredEvent) Name() string         { return "auth.user.registered" }
func (e UserRegisteredEvent) Payload() interface{} { return e }

type PasswordResetRequestedEvent struct {
	Email    string `json:"email"`
	Token    string `json:"token"`
	ResetURL string `json:"reset_url"`
}

func (e PasswordResetRequestedEvent) Name() string         { return "auth.password_reset.requested" }
func (e PasswordResetRequestedEvent) Payload() interface{} { return e }

type InvitationCreatedEvent struct {
	Email       string `json:"email"`
	CompanyID   string `json:"company_id"`
	CompanyName string `json:"company_name"`
	Role        string `json:"role"`
	Token       string `json:"token"`
	InviteURL   string `json:"invite_url"`
}

func (e InvitationCreatedEvent) Name() string         { return "auth.invitation.created" }
func (e InvitationCreatedEvent) Payload() interface{} { return e }

type OTPRequestedEvent struct {
	Contact string `json:"contact"`
	Method  string `json:"method"`
	Code    string `json:"code"`
}

func (e OTPRequestedEvent) Name() string         { return "auth.otp.requested" }
func (e OTPRequestedEvent) Payload() interface{} { return e }

type EmailVerificationRequestedEvent struct {
	Email string `json:"email"`
	Code  string `json:"code"`
}

func (e EmailVerificationRequestedEvent) Name() string         { return "auth.email_verification.requested" }
func (e EmailVerificationRequestedEvent) Payload() interface{} { return e }

type MFACodeRequestedEvent struct {
	Email   string `json:"email"`
	Code    string `json:"code"`
	Purpose string `json:"purpose"`
}

func (e MFACodeRequestedEvent) Name() string         { return "auth.mfa_code.requested" }
func (e MFACodeRequestedEvent) Payload() interface{} { return e }
func (e MFACodeRequestedEvent) EventID() string      { return "" }

type PortalActivationRequestedEvent struct {
	Email string `json:"email"`
	Code  string `json:"code"`
}

func (e PortalActivationRequestedEvent) Name() string         { return "auth.portal_activation.requested" }
func (e PortalActivationRequestedEvent) Payload() interface{} { return e }
func (e PortalActivationRequestedEvent) EventID() string      { return "" }

func (e InvitationCreatedEvent) EventID() string {
	return ""
}

func (e PasswordResetRequestedEvent) EventID() string {
	return ""
}

func (e UserRegisteredEvent) EventID() string {
	return ""
}

func (e OTPRequestedEvent) EventID() string {
	return ""
}

func (e EmailVerificationRequestedEvent) EventID() string {
	return ""
}
