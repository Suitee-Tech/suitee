package group

import (
	"time"

	"github.com/oginoino/toca/pkg/validation"
)

var validate = validation.New()

type Group struct {
	ID          string        `bson:"_id,omitempty" json:"id"`
	CompanyID   string        `bson:"company_id" json:"company_id"`
	Name        string        `bson:"name" json:"name"`
	Description string        `bson:"description" json:"description"`
	RoleID      string        `bson:"role_id" json:"role_id"` // Matches FunctionalRole
	Members     []GroupMember `bson:"members" json:"members"`
	CreatedBy   string        `bson:"created_by" json:"created_by"`
	CreatedAt   time.Time     `bson:"created_at" json:"created_at"`
	UpdatedAt   time.Time     `bson:"updated_at" json:"updated_at"`
}

type GroupMember struct {
	AccountID string    `bson:"account_id" json:"account_id"`
	AddedAt   time.Time `bson:"added_at" json:"added_at"`
	AddedBy   string    `bson:"added_by" json:"added_by"`
	Name      string    `bson:"-" json:"name"`
	AvatarURL string    `bson:"-" json:"avatar_url"`
}

func (g *Group) Validate() error {
	return validate.Struct(g)
}

type CreateGroupRequest struct {
	Name        string `json:"name" validate:"required"`
	Description string `json:"description"`
}

func (r *CreateGroupRequest) Validate() error {
	return validate.Struct(r)
}

type UpdateGroupRequest struct {
	Name        string `json:"name" validate:"required"`
	Description string `json:"description"`
}

func (r *UpdateGroupRequest) Validate() error {
	return validate.Struct(r)
}
