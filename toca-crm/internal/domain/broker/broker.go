package broker

import (
	"time"

	"github.com/google/uuid"
)

type Broker struct {
	ID     string `bson:"_id"`
	Name   string `bson:"name"`
	Role   string `bson:"role"`
	Email  string `bson:"email,omitempty"`
	Avatar string `bson:"avatar,omitempty"`
	Active bool   `bson:"active"`
	// MaxActiveLeads define a capacidade máxima de leads "ativos" atribuídos ao corretor.
	// 0 = sem limite (recomendado para não bloquear distribuição por engano).
	MaxActiveLeads int            `bson:"max_active_leads,omitempty"`
	Specialties    []string       `bson:"specialties,omitempty"`
	Regions        []string       `bson:"regions,omitempty"`
	Weight         float64        `bson:"weight,omitempty"`
	IsPriority     bool           `bson:"is_priority,omitempty"`
	Paused         bool           `bson:"paused,omitempty" json:"paused,omitempty"`
	BusinessHours  *BusinessHours `bson:"business_hours,omitempty" json:"businessHours,omitempty"`
	TenantID       string         `bson:"tenant_id"`
	CreatedAt      time.Time      `bson:"created_at"`
	UpdatedAt      time.Time      `bson:"updated_at"`
}

type BrokerFilter struct {
	Search      string
	Specialties []string
	Regions     []string
	Active      *bool
	Paused      *bool
	Role        string
	IsPriority  *bool
	Limit       int64
	Offset      int64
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
