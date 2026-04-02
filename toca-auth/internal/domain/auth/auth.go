package auth

import (
	"time"

	"github.com/go-playground/validator/v10"
	"github.com/golang-jwt/jwt/v5"
)

var validate = validator.New()

type Credential struct {
	ID           string    `json:"id" bson:"_id,omitempty"`
	AccountID    string    `json:"account_id" bson:"account_id" validate:"required"`
	Email        string    `json:"email" bson:"email" validate:"required,email"`
	PasswordHash string    `json:"-" bson:"password_hash" validate:"required"`
	IsVerified   bool      `json:"is_verified" bson:"is_verified"`
	Role         string    `json:"role" bson:"role"`
	CreatedAt    time.Time `json:"created_at" bson:"created_at"`
	UpdatedAt    time.Time `json:"updated_at" bson:"updated_at"`
}

func (c *Credential) Validate() error {
	return validate.Struct(c)
}

type TokenPair struct {
	AccessToken  string `json:"access_token"`
	RefreshToken string `json:"refresh_token"`
}

type Claims struct {
	jwt.RegisteredClaims
	AccountID        string   `json:"account_id"`
	Email            string   `json:"email"`
	Name             string   `json:"name,omitempty"`
	AvatarURL        string   `json:"avatar_url,omitempty"`
	Role             string   `json:"role"` // functional role
	Permission       string   `json:"permission"` // company access profile
	Type             string   `json:"type"` // individual or company
	TenantID         string   `json:"tenant_id,omitempty"`
	PartnerTenantIDs []string `json:"partner_tenant_ids,omitempty"`
}

type RegisterRequest struct {
	Email           string `json:"email" validate:"required,email"`
	Password        string `json:"password" validate:"required,min=8"`
	ConfirmPassword string `json:"confirm_password" validate:"required,eqfield=Password"`
	Type            string `json:"type" validate:"required,oneof=individual company"`

	// For Individual
	FirstName string `json:"firstname" validate:"required_if=Type individual"`
	LastName  string `json:"lastname" validate:"required_if=Type individual"`

	// For Company
	CompanyName string `json:"company_name" validate:"required_if=Type company"`
	TaxID       string `json:"tax_id" validate:"required_if=Type company"`
}

func (r *RegisterRequest) Validate() error {
	return validate.Struct(r)
}

type LoginRequest struct {
	Email    string `json:"email" validate:"required,email"`
	Password string `json:"password" validate:"required"`
}

func (l *LoginRequest) Validate() error {
	return validate.Struct(l)
}

type RefreshTokenRequest struct {
	RefreshToken string `json:"refresh_token" validate:"required"`
}

type CreateCompanyRequest struct {
	Name      string `json:"name" validate:"required"`
	LegalName string `json:"legal_name" validate:"required"`
	TaxID     string `json:"tax_id" validate:"required"`
	Email     string `json:"email" validate:"required,email"`
	Phone     string `json:"phone" validate:"required"`
	Address   struct {
		Street     string `json:"street" validate:"required"`
		Number     string `json:"number" validate:"required"`
		Complement string `json:"complement"`
		District   string `json:"district" validate:"required"`
		City       string `json:"city" validate:"required"`
		State      string `json:"state" validate:"required"`
		ZipCode    string `json:"zip_code" validate:"required"`
	} `json:"address" validate:"required"`
	Type string `json:"type"` // franchisor, franchisee
}

func (r *CreateCompanyRequest) Validate() error {
	return validate.Struct(r)
}

type AddUserRequest struct {
	FirstName string `json:"firstname" validate:"required"`
	LastName  string `json:"lastname" validate:"required"`
	Email     string `json:"email" validate:"required,email"`
	Password  string `json:"password" validate:"required,min=8"`
	Role      string `json:"role"` // functional role (e.g. broker, staff)
	Profile   string `json:"profile"` // company access level (e.g. admin, manager)
}

func (r *AddUserRequest) Validate() error {
	return validate.Struct(r)
}
