package repository

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-comm/internal/domain/message"
	"github.com/oginoino/toca/toca-comm/internal/domain/notification"
)

type InAppNotificationRepository interface {
	Create(ctx context.Context, n *notification.InAppNotification) error
	List(ctx context.Context, tenantID, userID string, limit, offset int) ([]*notification.InAppNotification, int, error)
	GetUnreadCount(ctx context.Context, tenantID, userID string) (int, error)
	MarkAsRead(ctx context.Context, id, tenantID, userID string) error
	MarkAllAsRead(ctx context.Context, tenantID, userID string) error
}

type MessageRepository interface {
	Create(ctx context.Context, msg *message.Message) error
	GetMessage(ctx context.Context, id, tenantID, accountID string) (*message.Message, error)
	GetMessages(ctx context.Context, channelID, tenantID string, limit, offset int) ([]*message.Message, int, error)
	SearchMessages(ctx context.Context, tenantID, accountID string, channelIDs []string, query string, tag string, limit, offset int) ([]*message.Message, int, error)
	UpdateMessageContent(ctx context.Context, id, tenantID, accountID, content string) error
	UpdateMessagePinStatus(ctx context.Context, id, tenantID, accountID string, pinned bool) error
	UpdateMessageReactions(ctx context.Context, id, tenantID, accountID string, reactions []message.Reaction) error
	DeleteMessage(ctx context.Context, id, tenantID, accountID string) error
	SaveMessage(ctx context.Context, msg *message.Message) error

	GetChannel(ctx context.Context, id, tenantID string) (*message.Channel, error)
	GetChannelByReference(ctx context.Context, tenantID, refID, refType string) (*message.Channel, error)
	ListChannels(ctx context.Context, tenantID, accountID, role string) ([]*message.Channel, error)
	ListChannelsByParticipant(ctx context.Context, participantID string) ([]*message.Channel, error)
	CreateChannel(ctx context.Context, c *message.Channel) error
	UpdateChannel(ctx context.Context, id, tenantID string, updates map[string]interface{}) (*message.Channel, error)
	UpdateChannelLastMessage(ctx context.Context, channelID string, msg *message.Message) error
	UpdateChannelStatus(ctx context.Context, channelID string, status message.ChannelStatus) error
	UpdateChannelParticipants(ctx context.Context, channelID string, participants []string) error
	UpdateChannelPinned(ctx context.Context, channelID, accountID string, pinned bool) error
	UpdateChannelMuted(ctx context.Context, channelID, accountID string, muted bool) error

	GetMetrics(ctx context.Context, tenantID string) (*message.Metrics, error)
	MarkMessagesAsRead(ctx context.Context, channelID, tenantID, participantID string) error

	GetTemplateByID(ctx context.Context, tenantID, id string) (*message.Template, error)
	GetTemplateByName(ctx context.Context, tenantID, name string) (*message.Template, error)
	ListTemplates(ctx context.Context, tenantID, category string) ([]*message.Template, error)
	CreateTemplate(ctx context.Context, t *message.Template) error
	UpdateTemplate(ctx context.Context, t *message.Template) error
	DeleteTemplate(ctx context.Context, tenantID, id string) error
}

type inAppNotificationPostgresRepository struct {
	db *database.PostgresDB
}

func NewInAppNotificationPostgresRepository(db *database.PostgresDB) InAppNotificationRepository {
	return &inAppNotificationPostgresRepository{db: db}
}

func (r *inAppNotificationPostgresRepository) Create(ctx context.Context, notif *notification.InAppNotification) error {
	notif.CreatedAt = time.Now()
	metadata, _ := json.Marshal(notif)
	query := `INSERT INTO comm.inapp_notifications (id, tenant_id, metadata) VALUES ($1, $2, $3) RETURNING created_at`
	return r.db.QueryRowContext(ctx, query, notif.ID, notif.TenantID, metadata).Scan(&notif.CreatedAt)
}

func (r *inAppNotificationPostgresRepository) GetByID(ctx context.Context, tenantID, id string) (*notification.InAppNotification, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM comm.inapp_notifications WHERE id = $1 AND tenant_id = $2", id, tenantID).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("inapp_notification not found: %w", err)
	}
	var n notification.InAppNotification
	json.Unmarshal(metadata, &n)
	return &n, nil
}

func (r *inAppNotificationPostgresRepository) Update(ctx context.Context, notif *notification.InAppNotification) error {
	metadata, _ := json.Marshal(notif)
	_, err := r.db.ExecContext(ctx, "UPDATE comm.inapp_notifications SET metadata = $1 WHERE id = $2 AND tenant_id = $3", metadata, notif.ID, notif.TenantID)
	return err
}

func (r *inAppNotificationPostgresRepository) List(ctx context.Context, tenantID, accountID string, limit, offset int) ([]*notification.InAppNotification, int, error) {
	return nil, 0, fmt.Errorf("not implemented in postgres pilot")
}

func (r *inAppNotificationPostgresRepository) GetUnreadCount(ctx context.Context, tenantID, accountID string) (int, error) {
	return 0, fmt.Errorf("not implemented in postgres pilot")
}

func (r *inAppNotificationPostgresRepository) MarkAllAsRead(ctx context.Context, tenantID, accountID string) error {
	return fmt.Errorf("not implemented in postgres pilot")
}

func (r *inAppNotificationPostgresRepository) MarkAsRead(ctx context.Context, id, tenantID, accountID string) error {
	return fmt.Errorf("not implemented in postgres pilot")
}

type messagePostgresRepository struct {
	db *database.PostgresDB
}

func NewMessagePostgresRepository(db *database.PostgresDB) MessageRepository {
	return &messagePostgresRepository{db: db}
}

func (r *messagePostgresRepository) CreateChannel(ctx context.Context, c *message.Channel) error {
	return fmt.Errorf("not implemented in postgres pilot")
}

func (r *messagePostgresRepository) GetChannel(ctx context.Context, id, tenantID string) (*message.Channel, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *messagePostgresRepository) GetChannelByReference(ctx context.Context, tenantID, refID, refType string) (*message.Channel, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *messagePostgresRepository) ListChannels(ctx context.Context, tenantID, accountID, role string) ([]*message.Channel, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *messagePostgresRepository) ListChannelsByParticipant(ctx context.Context, participantID string) ([]*message.Channel, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *messagePostgresRepository) UpdateChannel(ctx context.Context, id, tenantID string, updates map[string]interface{}) (*message.Channel, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *messagePostgresRepository) UpdateChannelMuted(ctx context.Context, channelID, accountID string, muted bool) error {
	return fmt.Errorf("not implemented in postgres pilot")
}

func (r *messagePostgresRepository) UpdateChannelParticipants(ctx context.Context, channelID string, participants []string) error {
	return fmt.Errorf("not implemented in postgres pilot")
}

func (r *messagePostgresRepository) UpdateChannelPinned(ctx context.Context, channelID, accountID string, pinned bool) error {
	return fmt.Errorf("not implemented in postgres pilot")
}

func (r *messagePostgresRepository) UpdateChannelStatus(ctx context.Context, channelID string, status message.ChannelStatus) error {
	return fmt.Errorf("not implemented in postgres pilot")
}

func (r *messagePostgresRepository) UpdateMessageContent(ctx context.Context, id, tenantID, accountID, content string) error {
	return fmt.Errorf("not implemented in postgres pilot")
}

func (r *messagePostgresRepository) UpdateMessagePinStatus(ctx context.Context, id, tenantID, accountID string, pinned bool) error {
	return fmt.Errorf("not implemented in postgres pilot")
}

func (r *messagePostgresRepository) UpdateMessageReactions(ctx context.Context, id, tenantID, accountID string, reactions []message.Reaction) error {
	return fmt.Errorf("not implemented in postgres pilot")
}

func (r *messagePostgresRepository) UpdateChannelLastMessage(ctx context.Context, channelID string, msg *message.Message) error {
	return fmt.Errorf("not implemented in postgres pilot")
}

func (r *messagePostgresRepository) CreateTemplate(ctx context.Context, t *message.Template) error {
	return fmt.Errorf("not implemented in postgres pilot")
}

func (r *messagePostgresRepository) DeleteTemplate(ctx context.Context, tenantID, id string) error {
	return fmt.Errorf("not implemented in postgres pilot")
}

func (r *messagePostgresRepository) Create(ctx context.Context, msg *message.Message) error {
	return r.SaveMessage(ctx, msg)
}

func (r *messagePostgresRepository) GetTemplateByID(ctx context.Context, tenantID, id string) (*message.Template, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *messagePostgresRepository) GetTemplateByName(ctx context.Context, tenantID, name string) (*message.Template, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *messagePostgresRepository) ListTemplates(ctx context.Context, tenantID, category string) ([]*message.Template, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *messagePostgresRepository) UpdateTemplate(ctx context.Context, t *message.Template) error {
	return fmt.Errorf("not implemented in postgres pilot")
}

func (r *messagePostgresRepository) DeleteMessage(ctx context.Context, id, tenantID, accountID string) error {
	return fmt.Errorf("not implemented in postgres pilot")
}

func (r *messagePostgresRepository) MarkMessagesAsRead(ctx context.Context, channelID, tenantID, participantID string) error {
	return fmt.Errorf("not implemented in postgres pilot")
}

func (r *messagePostgresRepository) SaveMessage(ctx context.Context, msg *message.Message) error {
	metadata, _ := json.Marshal(msg)
	query := `INSERT INTO comm.messages (id, tenant_id, metadata) VALUES ($1, $2, $3)`
	_, err := r.db.ExecContext(ctx, query, msg.ID, msg.TenantID, metadata)
	return err
}

func (r *messagePostgresRepository) SearchMessages(ctx context.Context, tenantID, accountID string, channelIDs []string, query string, tag string, limit, offset int) ([]*message.Message, int, error) {
	return nil, 0, fmt.Errorf("not implemented in postgres pilot")
}

func (r *messagePostgresRepository) GetMessage(ctx context.Context, id, tenantID, accountID string) (*message.Message, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *messagePostgresRepository) Update(ctx context.Context, msg *message.Message) error {
	metadata, _ := json.Marshal(msg)
	_, err := r.db.ExecContext(ctx, "UPDATE comm.messages SET metadata = $1 WHERE id = $2 AND tenant_id = $3", metadata, msg.ID, msg.TenantID)
	return err
}

func (r *messagePostgresRepository) GetMessages(ctx context.Context, channelID, tenantID string, limit, offset int) ([]*message.Message, int, error) {
	return nil, 0, fmt.Errorf("not implemented in postgres pilot")
}

func (r *messagePostgresRepository) GetMetrics(ctx context.Context, tenantID string) (*message.Metrics, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}

func (r *messagePostgresRepository) GetTemplate(ctx context.Context, id, tenantID string) (*message.Template, error) {
	return r.GetTemplateByID(ctx, tenantID, id)
}
