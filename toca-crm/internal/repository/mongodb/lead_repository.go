package mongodb

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
	"github.com/google/uuid"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type LeadRepository struct {
	db         *mongo.Database
	collection *mongo.Collection
}

func NewLeadRepository(db *mongo.Database) *LeadRepository {
	return &LeadRepository{
		db:         db,
		collection: db.Collection("leads"),
	}
}

func (r *LeadRepository) Create(ctx context.Context, l *lead.Lead) error {
	if l.DisplayID == "" {
		seqName := "lead"
		if l.TenantID != "" {
			seqName = l.TenantID + "_lead"
		}
		seq, err := database.NextSequence(ctx, r.db, seqName)
		if err == nil {
			l.DisplayID = fmt.Sprintf("LD-%04d", seq)
		}
	}
	_, err := r.collection.InsertOne(ctx, l)
	return err
}

func (r *LeadRepository) GetByID(ctx context.Context, id string) (*lead.Lead, error) {
	var l lead.Lead
	err := r.collection.FindOne(ctx, bson.M{"_id": id}).Decode(&l)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, errors.New("lead not found")
		}
		return nil, err
	}
	return &l, nil
}

func (r *LeadRepository) Update(ctx context.Context, l *lead.Lead) error {
	l.UpdatedAt = time.Now()
	filter := bson.M{"_id": l.ID}
	update := bson.M{"$set": l}

	result, err := r.collection.UpdateOne(ctx, filter, update)
	if err != nil {
		return err
	}

	if result.MatchedCount == 0 {
		return errors.New("lead not found")
	}

	return nil
}

// AssignBrokerIfUnassigned atribui um corretor somente se o lead ainda estiver sem assigned_broker_id.
// Retorna true quando a atribuição aconteceu (Matched/Modified), false quando já estava atribuído ou lead não existe.
func (r *LeadRepository) AssignBrokerIfUnassigned(ctx context.Context, leadID, tenantID, brokerID, details string) (bool, error) {
	now := time.Now()

	hist := lead.LeadHistory{
		ID:        uuid.New().String(),
		LeadID:    leadID,
		Action:    lead.LeadActionAssigned,
		Timestamp: now,
		Details:   details,
	}

	filter := bson.M{
		"_id":       leadID,
		"tenant_id": tenantID,
		"$or": []bson.M{
			{"assigned_broker_id": ""},
			{"assigned_broker_id": bson.M{"$exists": false}},
		},
	}

	update := bson.M{
		"$set": bson.M{
			"assigned_broker_id": brokerID,
			"updated_at":         now,
		},
		"$push": bson.M{
			"history": hist,
		},
	}

	res, err := r.collection.UpdateOne(ctx, filter, update)
	if err != nil {
		return false, err
	}
	return res.ModifiedCount > 0, nil
}

func (r *LeadRepository) Delete(ctx context.Context, id string) error {
	result, err := r.collection.DeleteOne(ctx, bson.M{"_id": id})
	if err != nil {
		return err
	}

	if result.DeletedCount == 0 {
		return errors.New("lead not found")
	}

	return nil
}

func (r *LeadRepository) List(ctx context.Context, tenantID string, limit, offset int64, status string, search string, role string, isClient *bool) ([]*lead.Lead, int64, error) {
	// Build filter with optional tenant ID
	filter := bson.M{}
	if tenantID != "" {
		filter["tenant_id"] = tenantID
	}

	// Add status filter
	if status != "" {
		filter["status"] = status
	}

	// Add search filter (name or email)
	if search != "" {
		filter["$or"] = []bson.M{
			{"name": bson.M{"$regex": search, "$options": "i"}},
			{"email": bson.M{"$regex": search, "$options": "i"}},
		}
	}
	
	if role != "" {
		filter["role"] = role
	}
	
	if isClient != nil {
		filter["is_client"] = *isClient
	}

	opts := options.Find().SetLimit(limit).SetSkip(offset).SetSort(bson.M{"created_at": -1})

	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, 0, err
	}
	defer cursor.Close(ctx)

	leads := make([]*lead.Lead, 0)
	if err = cursor.All(ctx, &leads); err != nil {
		return nil, 0, err
	}

	total, err := r.collection.CountDocuments(ctx, filter)
	if err != nil {
		return nil, 0, err
	}

	return leads, total, nil
}

func (r *LeadRepository) GetStats(ctx context.Context, tenantID string) (int64, map[string]int64, float64, error) {
	match := bson.M{}
	if tenantID != "" {
		match["tenant_id"] = tenantID
	}

	pipeline := mongo.Pipeline{
		{{Key: "$match", Value: match}},
		{{Key: "$group", Value: bson.M{
			"_id":   "$status",
			"count": bson.M{"$sum": 1},
		}}},
	}

	cursor, err := r.collection.Aggregate(ctx, pipeline)
	if err != nil {
		return 0, nil, 0, err
	}
	defer cursor.Close(ctx)

	var results []struct {
		Status string `bson:"_id"`
		Count  int64  `bson:"count"`
	}
	if err := cursor.All(ctx, &results); err != nil {
		return 0, nil, 0, err
	}

	byStatus := make(map[string]int64)
	var total int64
	var converted int64

	for _, res := range results {
		byStatus[res.Status] = res.Count
		total += res.Count
		if res.Status == "CONVERTED" {
			converted = res.Count
		}
	}

	var conversionRate float64
	if total > 0 {
		conversionRate = (float64(converted) / float64(total)) * 100
	}

	return total, byStatus, conversionRate, nil
}
