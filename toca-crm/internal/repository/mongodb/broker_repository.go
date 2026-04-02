package mongodb

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-crm/internal/domain/broker"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
)

type BrokerRepository struct {
	collection *mongo.Collection
}

func NewBrokerRepository(db *mongo.Database) *BrokerRepository {
	return &BrokerRepository{
		collection: db.Collection("brokers"),
	}
}

func (r *BrokerRepository) Create(ctx context.Context, b *broker.Broker) error {
	b.CreatedAt = time.Now()
	b.UpdatedAt = time.Now()
	if b.ID == "" {
		return errors.New("broker ID is required")
	}
	_, err := r.collection.InsertOne(ctx, b)
	if err != nil {
		return fmt.Errorf("failed to create broker: %w", err)
	}
	return nil
}

func (r *BrokerRepository) GetByID(ctx context.Context, id string) (*broker.Broker, error) {
	var b broker.Broker
	err := r.collection.FindOne(ctx, bson.M{"_id": id}).Decode(&b)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, fmt.Errorf("failed to get broker: %w", err)
	}
	return &b, nil
}

func (r *BrokerRepository) Update(ctx context.Context, b *broker.Broker) error {
	b.UpdatedAt = time.Now()
	filter := bson.M{"_id": b.ID, "tenant_id": b.TenantID}
	result, err := r.collection.UpdateOne(ctx, filter, bson.M{"$set": b})
	if err != nil {
		return fmt.Errorf("failed to update broker: %w", err)
	}
	if result.MatchedCount == 0 {
		return fmt.Errorf("broker not found")
	}
	return nil
}

func (r *BrokerRepository) Delete(ctx context.Context, id, tenantID string) error {
	filter := bson.M{"_id": id, "tenant_id": tenantID}
	result, err := r.collection.DeleteOne(ctx, filter)
	if err != nil {
		return fmt.Errorf("failed to delete broker: %w", err)
	}
	if result.DeletedCount == 0 {
		return fmt.Errorf("broker not found")
	}
	return nil
}

// BrokerPerformance holds aggregated performance metrics for a broker
type BrokerPerformance struct {
	SalesVolume    float64 `json:"sales_volume" bson:"sales_volume"`
	ActiveLeads    int     `json:"active_leads" bson:"active_leads"`
	ConversionRate float64 `json:"conversion_rate" bson:"conversion_rate"`
}

func (r *BrokerRepository) GetPerformance(ctx context.Context, brokerID, tenantID string) (*BrokerPerformance, error) {
	// Aggregate from leads collection to get broker-specific metrics
	leadsCol := r.collection.Database().Collection("leads")

	// Count total leads assigned to this broker
	totalFilter := bson.M{"tenant_id": tenantID, "assigned_broker_id": brokerID}
	totalLeads, err := leadsCol.CountDocuments(ctx, totalFilter)
	if err != nil {
		totalLeads = 0
	}

	// Count active leads (not converted/lost)
	activeFilter := bson.M{
		"tenant_id":          tenantID,
		"assigned_broker_id": brokerID,
		"status":             bson.M{"$nin": []string{"converted", "lost", "discarded"}},
	}
	activeLeads, err := leadsCol.CountDocuments(ctx, activeFilter)
	if err != nil {
		activeLeads = 0
	}

	// Count converted leads
	convertedFilter := bson.M{
		"tenant_id":          tenantID,
		"assigned_broker_id": brokerID,
		"status":             "converted",
	}
	convertedLeads, err := leadsCol.CountDocuments(ctx, convertedFilter)
	if err != nil {
		convertedLeads = 0
	}

	var conversionRate float64
	if totalLeads > 0 {
		conversionRate = float64(convertedLeads) / float64(totalLeads) * 100
	}

	return &BrokerPerformance{
		SalesVolume:    float64(convertedLeads),
		ActiveLeads:    int(activeLeads),
		ConversionRate: conversionRate,
	}, nil
}

func (r *BrokerRepository) List(ctx context.Context, tenantID string) ([]*broker.Broker, error) {
	filter := bson.M{"tenant_id": tenantID}
	cursor, err := r.collection.Find(ctx, filter)
	if err != nil {
		return nil, fmt.Errorf("failed to list brokers: %w", err)
	}
	defer cursor.Close(ctx)

	var brokers []*broker.Broker
	if err := cursor.All(ctx, &brokers); err != nil {
		return nil, fmt.Errorf("failed to decode brokers: %w", err)
	}
	return brokers, nil
}

func (r *BrokerRepository) GetByIDs(ctx context.Context, tenantID string, ids []string) (map[string]*broker.Broker, error) {
	if len(ids) == 0 {
		return map[string]*broker.Broker{}, nil
	}

	filter := bson.M{"tenant_id": tenantID, "_id": bson.M{"$in": ids}}
	cursor, err := r.collection.Find(ctx, filter)
	if err != nil {
		return nil, fmt.Errorf("failed to get brokers by ids: %w", err)
	}
	defer cursor.Close(ctx)

	var brokers []*broker.Broker
	if err := cursor.All(ctx, &brokers); err != nil {
		return nil, fmt.Errorf("failed to decode brokers: %w", err)
	}

	out := make(map[string]*broker.Broker, len(brokers))
	for _, b := range brokers {
		out[b.ID] = b
	}
	return out, nil
}
