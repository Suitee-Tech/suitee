package service

import (
	"context"
	"errors"
	"sync"

	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-comm/internal/domain/message"
)

// MessageService handles channel and message operations.
// Currently uses in-memory storage. Replace maps with a repository
// backed by MongoDB when persistence is required.
type MessageService struct {
	mu       sync.RWMutex
	channels map[string]*message.Channel   // channelID -> Channel
	messages map[string][]*message.Message // channelID -> []Message
}

func NewMessageService() *MessageService {
	return &MessageService{
		channels: make(map[string]*message.Channel),
		messages: make(map[string][]*message.Message),
	}
}

// CreateChannel creates a new messaging channel for a tenant
func (s *MessageService) CreateChannel(ctx context.Context, name string, channelType message.ChannelType, participants []string, entityID, entityType string) (*message.Channel, error) {
	tenantID, err := pkgcontext.GetTenantID(ctx)
	if err != nil {
		return nil, errors.New("tenant ID is required")
	}
	senderID, _ := pkgcontext.GetAccountID(ctx)

	ch := message.NewChannel(tenantID, name, channelType, senderID, participants)
	ch.EntityID = entityID
	ch.EntityType = entityType

	s.mu.Lock()
	s.channels[ch.ID] = ch
	s.messages[ch.ID] = []*message.Message{}
	s.mu.Unlock()

	return ch, nil
}

// GetChannel retrieves a channel by ID, scoped to the tenant
func (s *MessageService) GetChannel(ctx context.Context, channelID string) (*message.Channel, error) {
	tenantID, err := pkgcontext.GetTenantID(ctx)
	if err != nil {
		return nil, errors.New("tenant ID is required")
	}

	s.mu.RLock()
	ch, ok := s.channels[channelID]
	s.mu.RUnlock()

	if !ok || ch.TenantID != tenantID {
		return nil, errors.New("channel not found")
	}
	return ch, nil
}

// ListChannels returns all channels for the current tenant, optionally filtered by entity
func (s *MessageService) ListChannels(ctx context.Context, entityID string) ([]*message.Channel, error) {
	tenantID, err := pkgcontext.GetTenantID(ctx)
	if err != nil {
		return nil, errors.New("tenant ID is required")
	}

	s.mu.RLock()
	defer s.mu.RUnlock()

	var result []*message.Channel
	for _, ch := range s.channels {
		if ch.TenantID != tenantID {
			continue
		}
		if entityID != "" && ch.EntityID != entityID {
			continue
		}
		result = append(result, ch)
	}
	return result, nil
}

// SendMessage adds a message to a channel
func (s *MessageService) SendMessage(ctx context.Context, channelID, content string) (*message.Message, error) {
	tenantID, err := pkgcontext.GetTenantID(ctx)
	if err != nil {
		return nil, errors.New("tenant ID is required")
	}
	senderID, _ := pkgcontext.GetAccountID(ctx)

	s.mu.Lock()
	defer s.mu.Unlock()

	ch, ok := s.channels[channelID]
	if !ok || ch.TenantID != tenantID {
		return nil, errors.New("channel not found")
	}
	if ch.Status == message.ChannelStatusClosed {
		return nil, errors.New("channel is closed")
	}

	// Get sender name if provided in context, else fallback to ID
	senderName := senderID
	if name, ok := ctx.Value("sender_name").(string); ok && name != "" {
		senderName = name
	}

	msg := message.NewMessage(channelID, tenantID, senderID, senderName, content)
	s.messages[channelID] = append(s.messages[channelID], msg)

	// Update last message on channel
	ch.LastMessage = msg

	return msg, nil
}

// GetMessages returns paginated messages for a channel
func (s *MessageService) GetMessages(ctx context.Context, channelID string, limit, offset int) ([]*message.Message, int, error) {
	tenantID, err := pkgcontext.GetTenantID(ctx)
	if err != nil {
		return nil, 0, errors.New("tenant ID is required")
	}

	s.mu.RLock()
	ch, ok := s.channels[channelID]
	msgs := s.messages[channelID]
	s.mu.RUnlock()

	if !ok || ch.TenantID != tenantID {
		return nil, 0, errors.New("channel not found")
	}

	total := len(msgs)
	if limit <= 0 {
		limit = 50
	}
	if offset < 0 {
		offset = 0
	}
	if offset >= total {
		return []*message.Message{}, total, nil
	}

	end := offset + limit
	if end > total {
		end = total
	}

	// Return in reverse chronological order (newest last for chat UIs)
	slice := msgs[offset:end]
	return slice, total, nil
}

// MarkRead marks messages in a channel as read by the calling user
func (s *MessageService) MarkRead(ctx context.Context, channelID string) error {
	tenantID, err := pkgcontext.GetTenantID(ctx)
	if err != nil {
		return errors.New("tenant ID is required")
	}
	userID, _ := pkgcontext.GetAccountID(ctx)

	s.mu.Lock()
	defer s.mu.Unlock()

	ch, ok := s.channels[channelID]
	if !ok || ch.TenantID != tenantID {
		return errors.New("channel not found")
	}

	for _, msg := range s.messages[channelID] {
		alreadyRead := false
		for _, id := range msg.ReadBy {
			if id == userID {
				alreadyRead = true
				break
			}
		}
		if !alreadyRead {
			msg.ReadBy = append(msg.ReadBy, userID)
		}
	}
	return nil
}
