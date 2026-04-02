package broker

import (
	"time"

	"github.com/google/uuid"
)

type Broker struct {
	ID        string    `json:"id" bson:"_id"`
	Name      string    `json:"name" bson:"name"`
	Role      string    `json:"role" bson:"role"`
	Email     string    `json:"email,omitempty" bson:"email,omitempty"`
	Avatar    string    `json:"avatar,omitempty" bson:"avatar,omitempty"`
	Active    bool      `json:"active" bson:"active"`
	// MaxActiveLeads define a capacidade máxima de leads "ativos" atribuídos ao corretor.
	// 0 = sem limite (recomendado para não bloquear distribuição por engano).
	MaxActiveLeads int `json:"max_active_leads,omitempty" bson:"max_active_leads,omitempty"`
	TenantID  string    `json:"tenant_id" bson:"tenant_id"`
	CreatedAt time.Time `json:"created_at" bson:"created_at"`
	UpdatedAt time.Time `json:"updated_at" bson:"updated_at"`
}

func New(name, role, email, tenantID string) *Broker {
	now := time.Now()
	return &Broker{
		ID:        uuid.New().String(),
		Name:      name,
		Role:      role,
		Email:     email,
		Active:    true,
		TenantID:  tenantID,
		CreatedAt: now,
		UpdatedAt: now,
	}
}
