package maintenance

import (
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
)

type MaintenanceTicket struct {
	ID            bson.ObjectID `bson:"_id,omitempty" json:"id"`
	Type          string        `bson:"type" json:"type"` // Manutenção, Vistoria
	Category      string        `bson:"category" json:"category"`
	PropertyID    string        `bson:"property_id" json:"propertyId"`
	ContractID    string        `bson:"contract_id" json:"contractId"`
	PropertyTitle string        `bson:"property_title" json:"propertyTitle"`
	Requester     string        `bson:"requester" json:"requester"`
	Profile       string        `bson:"profile" json:"profile"` // Inquilino, Proprietário, Sistema
	Status        string        `bson:"status" json:"status"`
	Priority      string        `bson:"priority" json:"priority"`
	Description   string        `bson:"description,omitempty" json:"description,omitempty"`
	CreatedAt     time.Time     `bson:"created_at" json:"date"`
	UpdatedAt     time.Time     `bson:"updated_at" json:"updated_at"`
}
