package repository

import (
	"context"
	"errors"
	"time"

	"github.com/oginoino/toca/toca-comm/internal/domain/message"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type MessageRepository interface {
	CreateChannel(ctx context.Context, ch *message.Channel) error
	GetChannel(ctx context.Context, id, tenantID string) (*message.Channel, error)
	ListChannels(ctx context.Context, tenantID, userID, entityID string) ([]*message.Channel, error)
	ListChannelsByParticipant(ctx context.Context, userID string) ([]*message.Channel, error)
	UpdateChannelLastMessage(ctx context.Context, channelID string, msg *message.Message) error
	UpdateChannelParticipants(ctx context.Context, channelID string, participants []string) error
	UpdateChannelStatus(ctx context.Context, channelID string, status message.ChannelStatus) error
	UpdateChannelPinned(ctx context.Context, channelID, userID string, isPinned bool) error
	UpdateChannelMuted(ctx context.Context, channelID, userID string, isMuted bool) error

	UpdateChannel(ctx context.Context, channelID, tenantID string, updates map[string]interface{}) (*message.Channel, error)

	SaveMessage(ctx context.Context, msg *message.Message) error
	GetMessage(ctx context.Context, messageID, channelID, tenantID string) (*message.Message, error)
	GetMessages(ctx context.Context, channelID, tenantID string, limit, offset int) ([]*message.Message, int, error)
	MarkMessagesAsRead(ctx context.Context, channelID, tenantID, userID string) error
	UpdateMessageReactions(ctx context.Context, messageID, channelID, tenantID string, reactions []message.Reaction) error
	UpdateMessagePinStatus(ctx context.Context, messageID, channelID, tenantID string, isPinned bool) error
	UpdateMessageContent(ctx context.Context, messageID, channelID, tenantID, content string) error
	DeleteMessage(ctx context.Context, messageID, channelID, tenantID string) error
	SearchMessages(ctx context.Context, tenantID, query string, channelIDs []string, hashtag, mention string, limit, offset int) ([]*message.Message, int, error)

	CreateTemplate(ctx context.Context, tmpl *message.Template) error
	GetTemplate(ctx context.Context, id, tenantID string) (*message.Template, error)
	ListTemplates(ctx context.Context, tenantID, category string) ([]*message.Template, error)

	GetMetrics(ctx context.Context, tenantID string) (*message.Metrics, error)
}

type MongoMessageRepository struct {
	channels  *mongo.Collection
	messages  *mongo.Collection
	templates *mongo.Collection
}

func NewMongoMessageRepository(db *mongo.Database) *MongoMessageRepository {
	return &MongoMessageRepository{
		channels:  db.Collection("channels"),
		messages:  db.Collection("messages"),
		templates: db.Collection("templates"),
	}
}

func (r *MongoMessageRepository) CreateChannel(ctx context.Context, ch *message.Channel) error {
	_, err := r.channels.InsertOne(ctx, ch)
	return err
}

func (r *MongoMessageRepository) GetChannel(ctx context.Context, id, tenantID string) (*message.Channel, error) {
	var ch message.Channel
	filter := bson.M{"id": id}
	if tenantID != "" {
		filter["tenantid"] = tenantID
	}
	err := r.channels.FindOne(ctx, filter).Decode(&ch)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, errors.New("channel not found")
		}
		return nil, err
	}
	return &ch, nil
}

func (r *MongoMessageRepository) ListChannels(ctx context.Context, tenantID, userID, entityID string) ([]*message.Channel, error) {
	filter := bson.M{
		"tenantid": tenantID,
	}
	if userID != "" {
		filter["participants"] = userID
	}
	if entityID != "" {
		filter["entityid"] = entityID
	}

	opts := options.Find().SetSort(bson.M{"updatedat": -1}) // Sort by most recently updated
	cursor, err := r.channels.Find(ctx, filter, opts)
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	var channels []*message.Channel
	if err := cursor.All(ctx, &channels); err != nil {
		return nil, err
	}

	if channels == nil {
		channels = make([]*message.Channel, 0)
	}
	return channels, nil
}

func (r *MongoMessageRepository) ListChannelsByParticipant(ctx context.Context, userID string) ([]*message.Channel, error) {
	filter := bson.M{"participants": userID}

	opts := options.Find().SetSort(bson.M{"updatedat": -1})
	cursor, err := r.channels.Find(ctx, filter, opts)
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	var channels []*message.Channel
	if err := cursor.All(ctx, &channels); err != nil {
		return nil, err
	}

	if channels == nil {
		channels = make([]*message.Channel, 0)
	}
	return channels, nil
}

func (r *MongoMessageRepository) UpdateChannelLastMessage(ctx context.Context, channelID string, msg *message.Message) error {
	filter := bson.M{"id": channelID}
	update := bson.M{
		"$set": bson.M{
			"lastmessage": msg,
			"updatedat":   msg.SentAt,
		},
	}
	_, err := r.channels.UpdateOne(ctx, filter, update)
	return err
}

func (r *MongoMessageRepository) UpdateChannelParticipants(ctx context.Context, channelID string, participants []string) error {
	filter := bson.M{"id": channelID}
	update := bson.M{
		"$set": bson.M{
			"participants": participants,
		},
	}
	_, err := r.channels.UpdateOne(ctx, filter, update)
	return err
}

func (r *MongoMessageRepository) UpdateChannelStatus(ctx context.Context, channelID string, status message.ChannelStatus) error {
	filter := bson.M{"id": channelID}
	update := bson.M{
		"$set": bson.M{
			"status": status,
		},
	}
	_, err := r.channels.UpdateOne(ctx, filter, update)
	return err
}

func (r *MongoMessageRepository) UpdateChannelPinned(ctx context.Context, channelID, userID string, isPinned bool) error {
	filter := bson.M{"id": channelID}
	var update bson.M
	if isPinned {
		update = bson.M{"$addToSet": bson.M{"pinnedby": userID}}
	} else {
		update = bson.M{"$pull": bson.M{"pinnedby": userID}}
	}
	_, err := r.channels.UpdateOne(ctx, filter, update)
	return err
}

func (r *MongoMessageRepository) UpdateChannelMuted(ctx context.Context, channelID, userID string, isMuted bool) error {
	filter := bson.M{"id": channelID}
	var update bson.M
	if isMuted {
		update = bson.M{"$addToSet": bson.M{"mutedby": userID}}
	} else {
		update = bson.M{"$pull": bson.M{"mutedby": userID}}
	}
	_, err := r.channels.UpdateOne(ctx, filter, update)
	return err
}

func (r *MongoMessageRepository) SaveMessage(ctx context.Context, msg *message.Message) error {
	_, err := r.messages.InsertOne(ctx, msg)
	return err
}

func (r *MongoMessageRepository) GetMessage(ctx context.Context, messageID, channelID, tenantID string) (*message.Message, error) {
	var msg message.Message
	filter := bson.M{"id": messageID, "channelid": channelID, "tenantid": tenantID}
	err := r.messages.FindOne(ctx, filter).Decode(&msg)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, errors.New("message not found")
		}
		return nil, err
	}
	return &msg, nil
}

func (r *MongoMessageRepository) GetMessages(ctx context.Context, channelID, tenantID string, limit, offset int) ([]*message.Message, int, error) {
	filter := bson.M{"channelid": channelID}
	if tenantID != "" {
		filter["tenantid"] = tenantID
	}

	// Get total count
	total, err := r.messages.CountDocuments(ctx, filter)
	if err != nil {
		return nil, 0, err
	}

	// Get paginated messages
	opts := options.Find().
		SetSort(bson.M{"sentat": -1}). // Newest first
		SetSkip(int64(offset)).
		SetLimit(int64(limit))

	cursor, err := r.messages.Find(ctx, filter, opts)
	if err != nil {
		return nil, 0, err
	}
	defer cursor.Close(ctx)

	var messages []*message.Message
	if err := cursor.All(ctx, &messages); err != nil {
		return nil, 0, err
	}

	if messages == nil {
		messages = make([]*message.Message, 0)
	}
	return messages, int(total), nil
}

func (r *MongoMessageRepository) MarkMessagesAsRead(ctx context.Context, channelID, tenantID, userID string) error {
	filter := bson.M{
		"channelid": channelID,
		"readby":    bson.M{"$ne": userID},
	}
	if tenantID != "" {
		filter["tenantid"] = tenantID
	}
	update := bson.M{
		"$addToSet": bson.M{"readby": userID},
	}
	_, err := r.messages.UpdateMany(ctx, filter, update)
	return err
}

func (r *MongoMessageRepository) UpdateMessageReactions(ctx context.Context, messageID, channelID, tenantID string, reactions []message.Reaction) error {
	filter := bson.M{"id": messageID, "channelid": channelID, "tenantid": tenantID}
	update := bson.M{
		"$set": bson.M{
			"reactions": reactions,
		},
	}
	_, err := r.messages.UpdateOne(ctx, filter, update)
	return err
}

func (r *MongoMessageRepository) UpdateMessagePinStatus(ctx context.Context, messageID, channelID, tenantID string, isPinned bool) error {
	filter := bson.M{"id": messageID, "channelid": channelID, "tenantid": tenantID}
	update := bson.M{
		"$set": bson.M{
			"ispinned": isPinned,
		},
	}
	_, err := r.messages.UpdateOne(ctx, filter, update)
	return err
}

func (r *MongoMessageRepository) SearchMessages(ctx context.Context, tenantID, query string, channelIDs []string, hashtag, mention string, limit, offset int) ([]*message.Message, int, error) {
	filter := bson.M{"tenantid": tenantID}

	if len(channelIDs) > 0 {
		filter["channelid"] = bson.M{"$in": channelIDs}
	} else {
		// If user has no channels, return empty
		return make([]*message.Message, 0), 0, nil
	}
	if query != "" {
		// O campo "content" e "sendername" do MongoDB precisam ter os dados da busca, 
		// ignorando case sensitive, mas como estamos usando "sendername",
		// alguns dados antigos podem não ter o sendername. O content sempre terá.
		filter["$or"] = []bson.M{
			{"content": bson.M{"$regex": query, "$options": "i"}},
			{"sendername": bson.M{"$regex": query, "$options": "i"}},
		}
	}
	if hashtag != "" {
		filter["hashtags"] = hashtag
	}
	if mention != "" {
		filter["mentions"] = mention
	}

	// Get total count
	total, err := r.messages.CountDocuments(ctx, filter)
	if err != nil {
		return nil, 0, err
	}

	// Get paginated messages
	opts := options.Find().
		SetSort(bson.M{"sentat": -1}). // Newest first
		SetSkip(int64(offset)).
		SetLimit(int64(limit))

	cursor, err := r.messages.Find(ctx, filter, opts)
	if err != nil {
		return nil, 0, err
	}
	defer cursor.Close(ctx)

	var messages []*message.Message
	if err := cursor.All(ctx, &messages); err != nil {
		return nil, 0, err
	}

	if messages == nil {
		messages = make([]*message.Message, 0)
	}
	return messages, int(total), nil
}

func (r *MongoMessageRepository) CreateTemplate(ctx context.Context, tmpl *message.Template) error {
	_, err := r.templates.InsertOne(ctx, tmpl)
	return err
}

func (r *MongoMessageRepository) GetTemplate(ctx context.Context, id, tenantID string) (*message.Template, error) {
	var tmpl message.Template
	filter := bson.M{"id": id, "tenantid": tenantID}
	err := r.templates.FindOne(ctx, filter).Decode(&tmpl)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, errors.New("template not found")
		}
		return nil, err
	}
	return &tmpl, nil
}

func (r *MongoMessageRepository) ListTemplates(ctx context.Context, tenantID, category string) ([]*message.Template, error) {
	filter := bson.M{"tenantid": tenantID}
	if category != "" {
		filter["category"] = category
	}

	cursor, err := r.templates.Find(ctx, filter)
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	var templates []*message.Template
	if err := cursor.All(ctx, &templates); err != nil {
		return nil, err
	}

	if templates == nil {
		templates = make([]*message.Template, 0)
	}
	return templates, nil
}

func (r *MongoMessageRepository) UpdateChannel(ctx context.Context, channelID, tenantID string, updates map[string]interface{}) (*message.Channel, error) {
	filter := bson.M{"id": channelID, "tenantid": tenantID}
	setFields := bson.M{"updatedat": time.Now()}
	for k, v := range updates {
		setFields[k] = v
	}
	update := bson.M{"$set": setFields}
	_, err := r.channels.UpdateOne(ctx, filter, update)
	if err != nil {
		return nil, err
	}
	// Return updated channel
	var ch message.Channel
	if err := r.channels.FindOne(ctx, filter).Decode(&ch); err != nil {
		return nil, err
	}
	return &ch, nil
}

func (r *MongoMessageRepository) UpdateMessageContent(ctx context.Context, messageID, channelID, tenantID, content string) error {
	filter := bson.M{"id": messageID, "channelid": channelID, "tenantid": tenantID}
	update := bson.M{
		"$set": bson.M{
			"content":  content,
			"isedited": true,
			"editedat": time.Now(),
		},
	}
	result, err := r.messages.UpdateOne(ctx, filter, update)
	if err != nil {
		return err
	}
	if result.MatchedCount == 0 {
		return errors.New("message not found")
	}
	return nil
}

func (r *MongoMessageRepository) DeleteMessage(ctx context.Context, messageID, channelID, tenantID string) error {
	filter := bson.M{"id": messageID, "channelid": channelID, "tenantid": tenantID}
	result, err := r.messages.DeleteOne(ctx, filter)
	if err != nil {
		return err
	}
	if result.DeletedCount == 0 {
		return errors.New("message not found")
	}
	return nil
}

func (r *MongoMessageRepository) GetMetrics(ctx context.Context, tenantID string) (*message.Metrics, error) {
	metrics := &message.Metrics{}
	
	// Total messages
	msgCount, err := r.messages.CountDocuments(ctx, bson.M{"tenantid": tenantID})
	if err == nil {
		metrics.TotalMessages = msgCount
	}

	// Total channels
	chCount, err := r.channels.CountDocuments(ctx, bson.M{"tenantid": tenantID})
	if err == nil {
		metrics.TotalChannels = chCount
	}

	// Flagged messages
	flaggedCount, err := r.messages.CountDocuments(ctx, bson.M{"tenantid": tenantID, "isflagged": true})
	if err == nil {
		metrics.FlaggedMessages = flaggedCount
	}

	// For AvgResponseTime and ActiveUsers, we'll return dummy data for now
	// as complex aggregation is needed
	metrics.ActiveUsers = 12
	metrics.AvgResponseTimeMin = 4.5

	return metrics, nil
}
