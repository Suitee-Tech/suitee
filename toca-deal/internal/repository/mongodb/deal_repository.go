package mongodb

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-deal/internal/domain/deal"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type DealRepository struct {
	db         *mongo.Database
	collection *mongo.Collection
}

func NewDealRepository(db *mongo.Database) *DealRepository {
	repo := &DealRepository{
		db:         db,
		collection: db.Collection("deals"),
	}

	// Ensure index on signers.email and signers.account_id
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_, _ = repo.collection.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys: bson.M{"signers.email": 1},
	})
	_, _ = repo.collection.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys: bson.M{"signers.account_id": 1},
	})
	_, _ = repo.collection.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys: bson.M{"parties.email": 1},
	})
	_, _ = repo.collection.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys: bson.M{"parties.account_id": 1},
	})
	_, _ = repo.collection.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys: bson.M{"parties.lead_id": 1},
	})
	_, _ = repo.collection.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys: bson.D{{Key: "tenant_id", Value: 1}, {Key: "broker_id", Value: 1}, {Key: "created_at", Value: -1}},
	})

	return repo
}

func (r *DealRepository) Create(ctx context.Context, d *deal.Deal) error {
	if d.ID == "" {
		d.ID = bson.NewObjectID().Hex()
	}

	if d.DisplayID == "" {
		seqName := "deal"
		if d.TenantID != "" {
			seqName = d.TenantID + "_deal"
		}
		seq, err := database.NextSequence(ctx, r.db, seqName)
		if err == nil {
			d.DisplayID = fmt.Sprintf("DL-%04d", seq)
		}
	}

	d.EnsurePartiesFromLegacy()
	d.SyncLegacyIDsFromParties()
	d.CreatedAt = time.Now()
	d.UpdatedAt = time.Now()
	_, err := r.collection.InsertOne(ctx, d)
	return err
}

func (r *DealRepository) GetByID(ctx context.Context, tenantID, id string) (*deal.Deal, error) {
	var d deal.Deal
	err := r.collection.FindOne(ctx, bson.M{"_id": id, "tenant_id": tenantID}).Decode(&d)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, errors.New("deal not found")
		}
		return nil, err
	}
	d.EnsurePartiesFromLegacy()
	return &d, nil
}

func (r *DealRepository) GetByIDScoped(ctx context.Context, tenantID, id, brokerID string) (*deal.Deal, error) {
	var d deal.Deal
	err := r.collection.FindOne(ctx, bson.M{"_id": id, "tenant_id": tenantID, "broker_id": brokerID}).Decode(&d)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, errors.New("deal not found")
		}
		return nil, err
	}
	d.EnsurePartiesFromLegacy()
	return &d, nil
}

func (r *DealRepository) Update(ctx context.Context, d *deal.Deal) error {
	d.EnsurePartiesFromLegacy()
	d.SyncLegacyIDsFromParties()
	d.UpdatedAt = time.Now()
	filter := bson.M{"_id": d.ID, "tenant_id": d.TenantID}
	update := bson.M{"$set": d}

	result, err := r.collection.UpdateOne(ctx, filter, update)
	if err != nil {
		return err
	}

	if result.MatchedCount == 0 {
		return errors.New("deal not found")
	}

	return nil
}

func (r *DealRepository) Delete(ctx context.Context, tenantID, id string) error {
	filter := bson.M{"_id": id, "tenant_id": tenantID}
	result, err := r.collection.DeleteOne(ctx, filter)
	if err != nil {
		return err
	}

	if result.DeletedCount == 0 {
		return errors.New("deal not found")
	}

	return nil
}

func (r *DealRepository) DeleteScoped(ctx context.Context, tenantID, id, brokerID string) error {
	filter := bson.M{"_id": id, "tenant_id": tenantID, "broker_id": brokerID}
	result, err := r.collection.DeleteOne(ctx, filter)
	if err != nil {
		return err
	}
	if result.DeletedCount == 0 {
		return errors.New("deal not found")
	}
	return nil
}

func (r *DealRepository) List(ctx context.Context, tenantID string, limit, offset int64) ([]*deal.Deal, int64, error) {
	filter := bson.M{"tenant_id": tenantID}
	opts := options.Find().SetLimit(limit).SetSkip(offset).SetSort(bson.M{"created_at": -1})

	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, 0, err
	}
	defer cursor.Close(ctx)

	var deals []*deal.Deal
	if err = cursor.All(ctx, &deals); err != nil {
		return nil, 0, err
	}

	total, err := r.collection.CountDocuments(ctx, filter)
	if err != nil {
		return nil, 0, err
	}

	r.ensureDealsParties(deals)
	return deals, total, nil
}

func (r *DealRepository) ListScoped(ctx context.Context, tenantID, brokerID string, limit, offset int64) ([]*deal.Deal, int64, error) {
	filter := bson.M{"tenant_id": tenantID, "broker_id": brokerID}
	opts := options.Find().SetLimit(limit).SetSkip(offset).SetSort(bson.M{"created_at": -1})

	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, 0, err
	}
	defer cursor.Close(ctx)

	var deals []*deal.Deal
	if err = cursor.All(ctx, &deals); err != nil {
		return nil, 0, err
	}

	total, err := r.collection.CountDocuments(ctx, filter)
	if err != nil {
		return nil, 0, err
	}

	r.ensureDealsParties(deals)
	return deals, total, nil
}

func (r *DealRepository) ListByCustomerIDs(ctx context.Context, tenantID string, customerIDs []string, limit, offset int64) ([]*deal.Deal, int64, error) {
	filter := bson.M{"tenant_id": tenantID, "customer_id": bson.M{"$in": customerIDs}}
	opts := options.Find().SetLimit(limit).SetSkip(offset).SetSort(bson.M{"created_at": -1})

	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, 0, err
	}
	defer cursor.Close(ctx)

	var deals []*deal.Deal
	if err = cursor.All(ctx, &deals); err != nil {
		return nil, 0, err
	}

	total, err := r.collection.CountDocuments(ctx, filter)
	if err != nil {
		return nil, 0, err
	}

	r.ensureDealsParties(deals)
	return deals, total, nil
}

func (r *DealRepository) ListByCustomerIDsScoped(ctx context.Context, tenantID, brokerID string, customerIDs []string, limit, offset int64) ([]*deal.Deal, int64, error) {
	filter := bson.M{"tenant_id": tenantID, "broker_id": brokerID, "customer_id": bson.M{"$in": customerIDs}}
	opts := options.Find().SetLimit(limit).SetSkip(offset).SetSort(bson.M{"created_at": -1})

	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, 0, err
	}
	defer cursor.Close(ctx)

	var deals []*deal.Deal
	if err = cursor.All(ctx, &deals); err != nil {
		return nil, 0, err
	}

	total, err := r.collection.CountDocuments(ctx, filter)
	if err != nil {
		return nil, 0, err
	}

	r.ensureDealsParties(deals)
	return deals, total, nil
}

func (r *DealRepository) GetStats(ctx context.Context, tenantID string) (int64, float64, error) {
	// Active Proposals
	proposalFilter := bson.M{
		"tenant_id": tenantID,
		"status":    deal.StatusProposal,
	}
	proposalCount, err := r.collection.CountDocuments(ctx, proposalFilter)
	if err != nil {
		return 0, 0, err
	}

	// Monthly Sales Value
	now := time.Now()
	startOfMonth := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, now.Location())
	nextMonth := startOfMonth.AddDate(0, 1, 0)

	salesPipeline := mongo.Pipeline{
		{{Key: "$match", Value: bson.M{
			"tenant_id": tenantID,
			"status":    deal.StatusConverted,
			"type":      deal.TypeSale,
			"updated_at": bson.M{
				"$gte": startOfMonth,
				"$lt":  nextMonth,
			},
		}}},
		{{Key: "$group", Value: bson.M{
			"_id":   nil,
			"total": bson.M{"$sum": "$value"},
		}}},
	}

	cursor, err := r.collection.Aggregate(ctx, salesPipeline)
	if err != nil {
		return 0, 0, err
	}
	defer cursor.Close(ctx)

	var result []struct {
		Total float64 `bson:"total"`
	}
	if err := cursor.All(ctx, &result); err != nil {
		return 0, 0, err
	}

	var totalSales float64
	if len(result) > 0 {
		totalSales = result[0].Total
	}

	return proposalCount, totalSales, nil
}

func (r *DealRepository) GetStatsScoped(ctx context.Context, tenantID, brokerID string) (int64, float64, error) {
	proposalFilter := bson.M{
		"tenant_id": tenantID,
		"broker_id": brokerID,
		"status":    deal.StatusProposal,
	}
	proposalCount, err := r.collection.CountDocuments(ctx, proposalFilter)
	if err != nil {
		return 0, 0, err
	}

	now := time.Now()
	startOfMonth := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, now.Location())
	nextMonth := startOfMonth.AddDate(0, 1, 0)

	salesPipeline := mongo.Pipeline{
		{{Key: "$match", Value: bson.M{
			"tenant_id": tenantID,
			"broker_id": brokerID,
			"status":    deal.StatusConverted,
			"type":      deal.TypeSale,
			"updated_at": bson.M{
				"$gte": startOfMonth,
				"$lt":  nextMonth,
			},
		}}},
		{{Key: "$group", Value: bson.M{
			"_id":   nil,
			"total": bson.M{"$sum": "$value"},
		}}},
	}

	cursor, err := r.collection.Aggregate(ctx, salesPipeline)
	if err != nil {
		return 0, 0, err
	}
	defer cursor.Close(ctx)

	var result []struct {
		Total float64 `bson:"total"`
	}
	if err := cursor.All(ctx, &result); err != nil {
		return 0, 0, err
	}

	var totalSales float64
	if len(result) > 0 {
		totalSales = result[0].Total
	}

	return proposalCount, totalSales, nil
}

func (r *DealRepository) ensureDealsParties(deals []*deal.Deal) {
	for _, d := range deals {
		if d == nil {
			continue
		}
		d.EnsurePartiesFromLegacy()
	}
}

func (r *DealRepository) FindByPartyEmail(ctx context.Context, email string) ([]*deal.Deal, error) {
	filter := bson.M{
		"$or": []bson.M{
			{"parties.email": email},
			{"signers.email": email},
		},
	}
	opts := options.Find().SetSort(bson.M{"created_at": -1})

	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	var deals []*deal.Deal
	if err = cursor.All(ctx, &deals); err != nil {
		return nil, err
	}
	r.ensureDealsParties(deals)
	return deals, nil
}

func (r *DealRepository) FindBySignerEmail(ctx context.Context, email string) ([]*deal.Deal, error) {
	return r.FindByPartyEmail(ctx, email)
}

func (r *DealRepository) FindByPartyAccountID(ctx context.Context, accountID string) ([]*deal.Deal, error) {
	filter := bson.M{
		"$or": []bson.M{
			{"parties.account_id": accountID},
			{"signers.account_id": accountID},
		},
	}
	opts := options.Find().SetSort(bson.M{"created_at": -1})

	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	var deals []*deal.Deal
	if err = cursor.All(ctx, &deals); err != nil {
		return nil, err
	}
	r.ensureDealsParties(deals)
	return deals, nil
}

func (r *DealRepository) FindBySignerAccountID(ctx context.Context, accountID string) ([]*deal.Deal, error) {
	return r.FindByPartyAccountID(ctx, accountID)
}

func (r *DealRepository) FindByPartyLeadID(ctx context.Context, leadID string) ([]*deal.Deal, error) {
	filter := bson.M{
		"$or": []bson.M{
			{"parties.lead_id": leadID},
			{"customer_id": leadID},
			{"owner_id": leadID},
		},
	}
	opts := options.Find().SetSort(bson.M{"created_at": -1})

	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	var deals []*deal.Deal
	if err = cursor.All(ctx, &deals); err != nil {
		return nil, err
	}
	r.ensureDealsParties(deals)
	return deals, nil
}

func (r *DealRepository) FindBySignerIdentity(ctx context.Context, accountID, email string) ([]*deal.Deal, error) {
	or := []bson.M{}
	if accountID != "" {
		or = append(or, bson.M{"signers.account_id": accountID})
		or = append(or, bson.M{"parties.account_id": accountID})
	}
	if email != "" {
		or = append(or, bson.M{"signers.email": email})
		or = append(or, bson.M{"parties.email": email})
	}
	if len(or) == 0 {
		return []*deal.Deal{}, nil
	}

	filter := bson.M{"$or": or}
	opts := options.Find().SetSort(bson.M{"created_at": -1})

	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	var deals []*deal.Deal
	if err = cursor.All(ctx, &deals); err != nil {
		return nil, err
	}
	r.ensureDealsParties(deals)
	return deals, nil
}
