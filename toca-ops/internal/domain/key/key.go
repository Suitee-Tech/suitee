package key

import (
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
)

type Key struct {
	ID          bson.ObjectID `bson:"_id,omitempty" json:"id"`
	PropertyID  string        `bson:"property_id" json:"property_id"`
	Code        string        `bson:"code" json:"code"`
	Location    string        `bson:"location" json:"location"` // e.g., "Office Safe 1"
	Status      string        `bson:"status" json:"status"` // Available, Checked Out
	CheckedOutBy string       `bson:"checked_out_by,omitempty" json:"checked_out_by,omitempty"`
	CheckedOutAt *time.Time   `bson:"checked_out_at,omitempty" json:"checked_out_at,omitempty"`
}
