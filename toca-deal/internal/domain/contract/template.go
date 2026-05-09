package contract

import "time"

type ContractTemplate struct {
	ID          string    `json:"id" bson:"_id"`
	Name        string    `json:"name" bson:"name" validate:"required"`
	Description string    `json:"description" bson:"description"`
	Content     string    `json:"content" bson:"content"`     // Base64 encoded DOCX file
	Variables   []string  `json:"variables" bson:"variables"` // e.g. ["buyer_name", "property_address", "deal_value"]
	CreatedAt   time.Time `json:"created_at" bson:"created_at"`
	UpdatedAt   time.Time `json:"updated_at" bson:"updated_at"`
	TenantID    string    `json:"tenant_id" bson:"tenant_id"`
}
