package auth

import "time"

type PasswordResetToken struct {
	ID        string    `bson:"_id,omitempty"`
	Email     string    `bson:"email"`
	Token     string    `bson:"token"`
	ExpiresAt time.Time `bson:"expires_at"`
	Used      bool      `bson:"used"`
	CreatedAt time.Time `bson:"created_at"`
}

type ForgotPasswordRequest struct {
	Email string `json:"email" validate:"required,email"`
}

// ResetPasswordWithSessionRequest carrega a SESSÃO DE RECUPERAÇÃO que o link do
// Supabase entrega no fragmento da URL (#access_token=...&refresh_token=...
// &type=recovery) mais a senha nova.
//
// O par de tokens vai para o backend, que valida e troca a senha no provedor
// com a service role. Substitui o `ResetPasswordRequest` (token local em
// `toca_auth.password_resets`), removido no P1/A14 porque o token nunca era
// criado — e substitui também o caminho em que o navegador chamava o Supabase
// direto, que era o único motivo para a anon key existir em /env.js.
type ResetPasswordWithSessionRequest struct {
	AccessToken  string `json:"access_token" validate:"required"`
	RefreshToken string `json:"refresh_token" validate:"required"`
	NewPassword  string `json:"new_password" validate:"required,min=8"`
}

func (r *ResetPasswordWithSessionRequest) Validate() error {
	return validate.Struct(r)
}
