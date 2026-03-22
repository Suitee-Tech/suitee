package message

import (
	"time"

	"github.com/google/uuid"
)

// ChannelType represents the type of a message channel
type ChannelType string

const (
	ChannelTypeDirect  ChannelType = "direct"  // 1-to-1 between users
	ChannelTypeGroup   ChannelType = "group"   // Group conversation
	ChannelTypeSupport ChannelType = "support" // Client support thread
	ChannelTypeLead    ChannelType = "lead"    // Linked to a lead
	ChannelTypeDeal    ChannelType = "deal"    // Linked to a deal
)

// ChannelStatus represents the status of a message channel
type ChannelStatus string

const (
	ChannelStatusOpen   ChannelStatus = "open"
	ChannelStatusClosed ChannelStatus = "closed"
)

// Channel represents a messaging channel (group/room)
type Channel struct {
	ID           string        `json:"id"`
	TenantID     string        `json:"tenant_id"`
	Name         string        `json:"name"`
	Type         ChannelType   `json:"type"`
	Status       ChannelStatus `json:"status"`
	Participants []string      `json:"participants"` // Account IDs
	EntityID     string        `json:"entity_id,omitempty"`   // Optional: linked lead/deal ID
	EntityType   string        `json:"entity_type,omitempty"` // "lead", "deal", "contract"
	CreatedBy    string        `json:"created_by"`
	CreatedAt    time.Time     `json:"created_at"`
	UpdatedAt    time.Time     `json:"updated_at"`
	LastMessage  *Message      `json:"last_message,omitempty"`
}

// NewChannel creates a new Channel with generated ID and timestamps
func NewChannel(tenantID, name string, channelType ChannelType, createdBy string, participants []string) *Channel {
	now := time.Now()
	return &Channel{
		ID:           uuid.New().String(),
		TenantID:     tenantID,
		Name:         name,
		Type:         channelType,
		Status:       ChannelStatusOpen,
		Participants: participants,
		CreatedBy:    createdBy,
		CreatedAt:    now,
		UpdatedAt:    now,
	}
}

// Message represents a message sent in a channel
type Message struct {
	ID          string    `json:"id"`
	ChannelID   string    `json:"channel_id"`
	TenantID    string    `json:"tenant_id"`
	SenderID    string    `json:"sender_id"`
	SenderName  string    `json:"sender_name"`
	Content     string    `json:"content"`
	ContentType string    `json:"content_type"` // "text", "image", "file"
	SentAt      time.Time `json:"sent_at"`
	ReadBy      []string  `json:"read_by"` // Account IDs who read the message
}

// NewMessage creates a new Message with generated ID and timestamp
func NewMessage(channelID, tenantID, senderID, senderName, content string) *Message {
	return &Message{
		ID:          uuid.New().String(),
		ChannelID:   channelID,
		TenantID:    tenantID,
		SenderID:    senderID,
		SenderName:  senderName,
		Content:     content,
		ContentType: "text",
		SentAt:      time.Now(),
		ReadBy:      []string{senderID},
	}
}
