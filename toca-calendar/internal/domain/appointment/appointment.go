package appointment

import (
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
)

type Appointment struct {
	ID          bson.ObjectID `bson:"_id,omitempty" json:"id"`
	Title       string        `bson:"title" json:"title"`
	Date        string        `bson:"date" json:"date"` // YYYY-MM-DD
	Time        string        `bson:"time" json:"time"` // HH:MM
	EndTime     string        `bson:"end_time" json:"endTime"` // HH:MM
	Type        string        `bson:"type" json:"type"` // Visita, Reunião, Vistoria, Outro
	Client      string        `bson:"client" json:"client"`
	ClientID    string        `bson:"client_id" json:"clientId"`
	Property    string        `bson:"property" json:"property"`
	PropertyID  string        `bson:"property_id" json:"propertyId"`
	AgentID     string        `bson:"agent_id" json:"agentId"`
	Status      string        `bson:"status" json:"status"` // Agendado, Concluído, Cancelado
	Description string        `bson:"description,omitempty" json:"description,omitempty"`
	CreatedAt   time.Time     `bson:"created_at" json:"createdAt"`
	UpdatedAt   time.Time     `bson:"updated_at" json:"updatedAt"`
}
