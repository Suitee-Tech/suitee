package mongodb

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/charge"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type chargeRepository struct {
	collection *mongo.Collection
}

func NewChargeRepository(db *mongo.Database) charge.RepositoryInterface {
	return &chargeRepository{
		collection: db.Collection("charges"),
	}
}

func (r *chargeRepository) Create(ctx context.Context, c *charge.Charge) error {
	model := toChargeModel(c)
	_, err := r.collection.InsertOne(ctx, model)
	if err != nil {
		return fmt.Errorf("failed to create charge: %w", err)
	}
	return nil
}

func (r *chargeRepository) GetByID(ctx context.Context, tenantID, id string) (*charge.Charge, error) {
	var m ChargeModel
	err := r.collection.FindOne(ctx, bson.M{"_id": id, "tenant_id": tenantID}).Decode(&m)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, fmt.Errorf("failed to get charge: %w", err)
	}
	return fromChargeModel(&m), nil
}

func (r *chargeRepository) Update(ctx context.Context, c *charge.Charge) error {
	c.UpdatedAt = time.Now()
	model := toChargeModel(c)
	filter := bson.M{"_id": c.ID, "tenant_id": c.TenantID}
	update := bson.M{"$set": model}

	result, err := r.collection.UpdateOne(ctx, filter, update)
	if err != nil {
		return fmt.Errorf("failed to update charge: %w", err)
	}
	if result.MatchedCount == 0 {
		return fmt.Errorf("charge not found")
	}
	return nil
}

func (r *chargeRepository) List(ctx context.Context, tenantID, contractID, status, referenceMonth string, limit, offset int64) ([]*charge.Charge, int64, error) {
	filter := bson.M{"tenant_id": tenantID}
	if contractID != "" {
		filter["contract_id"] = contractID
	}
	if status != "" {
		if strings.Contains(status, ",") {
			parts := strings.Split(status, ",")
			in := make([]string, 0, len(parts))
			for _, p := range parts {
				p = strings.TrimSpace(p)
				if p != "" {
					in = append(in, p)
				}
			}
			if len(in) > 0 {
				filter["status"] = bson.M{"$in": in}
			}
		} else {
			filter["status"] = status
		}
	}
	if referenceMonth != "" {
		filter["reference_month"] = referenceMonth
	}

	total, err := r.collection.CountDocuments(ctx, filter)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to count charges: %w", err)
	}

	opts := options.Find().SetLimit(limit).SetSkip(offset).SetSort(bson.M{"created_at": -1})
	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to list charges: %w", err)
	}
	defer cursor.Close(ctx)

	var models []*ChargeModel
	if err := cursor.All(ctx, &models); err != nil {
		return nil, 0, fmt.Errorf("failed to decode charges: %w", err)
	}
	
	var charges []*charge.Charge
	for _, m := range models {
		charges = append(charges, fromChargeModel(m))
	}
	return charges, total, nil
}

func (r *chargeRepository) ListByPartyIDs(ctx context.Context, tenantID string, partyIDs []string, status, referenceMonth string, limit, offset int64) ([]*charge.Charge, int64, error) {
	filter := bson.M{"tenant_id": tenantID}
	filter["$or"] = []bson.M{
		{"tenant_party_id": bson.M{"$in": partyIDs}},
		{"owner_id": bson.M{"$in": partyIDs}},
	}
	if status != "" {
		if strings.Contains(status, ",") {
			parts := strings.Split(status, ",")
			in := make([]string, 0, len(parts))
			for _, p := range parts {
				p = strings.TrimSpace(p)
				if p != "" {
					in = append(in, p)
				}
			}
			if len(in) > 0 {
				filter["status"] = bson.M{"$in": in}
			}
		} else {
			filter["status"] = status
		}
	}
	if referenceMonth != "" {
		filter["reference_month"] = referenceMonth
	}

	total, err := r.collection.CountDocuments(ctx, filter)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to count charges: %w", err)
	}

	opts := options.Find().SetLimit(limit).SetSkip(offset).SetSort(bson.M{"created_at": -1})
	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to list charges: %w", err)
	}
	defer cursor.Close(ctx)

	var models []*ChargeModel
	if err := cursor.All(ctx, &models); err != nil {
		return nil, 0, fmt.Errorf("failed to decode charges: %w", err)
	}

	var charges []*charge.Charge
	for _, m := range models {
		charges = append(charges, fromChargeModel(m))
	}
	return charges, total, nil
}

func (r *chargeRepository) ListOverdue(ctx context.Context, tenantID string) ([]*charge.Charge, error) {
	now := time.Now()
	filter := bson.M{
		"tenant_id": tenantID,
		"$or": []bson.M{
			{"status": string(charge.StatusOverdue)},
			{
				"status":   string(charge.StatusPending),
				"due_date": bson.M{"$lt": now},
			},
		},
	}

	opts := options.Find().SetSort(bson.M{"due_date": 1})
	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, fmt.Errorf("failed to list overdue charges: %w", err)
	}
	defer cursor.Close(ctx)

	var models []*ChargeModel
	if err := cursor.All(ctx, &models); err != nil {
		return nil, fmt.Errorf("failed to decode overdue charges: %w", err)
	}
	
	var charges []*charge.Charge
	for _, m := range models {
		charges = append(charges, fromChargeModel(m))
	}
	return charges, nil
}

func (r *chargeRepository) BulkUpdateStatus(ctx context.Context, tenantID string, ids []string, status charge.Status) error {
	if len(ids) == 0 {
		return nil
	}
	filter := bson.M{"_id": bson.M{"$in": ids}, "tenant_id": tenantID}
	update := bson.M{"$set": bson.M{"status": status, "updated_at": time.Now()}}
	_, err := r.collection.UpdateMany(ctx, filter, update)
	if err != nil {
		return fmt.Errorf("failed to bulk update charges: %w", err)
	}
	return nil
}

func (r *chargeRepository) ListByDealAndCustomer(ctx context.Context, dealID, accountID, role string) ([]*charge.Charge, error) {
	filter := bson.M{}

	// Actually, charges are tied to contract_id in financial domain. But wait, in toca-deal, they query by tenant_id, property_id, and tenant_party_id.
	// Since financial service has tenant_party_id and owner_id...
	// Let's check how charges are structured here.
	if role == "LOCATARIO" || role == "INQUILINO" || role == "COMPRADOR" {
		filter["tenant_party_id"] = accountID
	} else if role == "PROPRIETARIO" || role == "VENDEDOR" {
		filter["owner_id"] = accountID
	} else {
		// fallback
		filter["$or"] = []bson.M{
			{"tenant_party_id": accountID},
			{"owner_id": accountID},
		}
	}

	opts := options.Find().SetSort(bson.M{"created_at": -1})
	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, fmt.Errorf("failed to list internal charges: %w", err)
	}
	defer cursor.Close(ctx)

	var models []*ChargeModel
	if err := cursor.All(ctx, &models); err != nil {
		return nil, fmt.Errorf("failed to decode internal charges: %w", err)
	}
	
	var charges []*charge.Charge
	for _, m := range models {
		charges = append(charges, fromChargeModel(m))
	}
	return charges, nil
}
func (r *chargeRepository) ListByIDs(ctx context.Context, tenantID string, ids []string) ([]*charge.Charge, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	filter := bson.M{"_id": bson.M{"$in": ids}, "tenant_id": tenantID}
	cursor, err := r.collection.Find(ctx, filter)
	if err != nil {
		return nil, fmt.Errorf("failed to list charges by IDs: %w", err)
	}
	defer cursor.Close(ctx)
	var models []*ChargeModel
	if err := cursor.All(ctx, &models); err != nil {
		return nil, fmt.Errorf("failed to decode charges: %w", err)
	}
	var charges []*charge.Charge
	for _, m := range models {
		charges = append(charges, fromChargeModel(m))
	}
	return charges, nil
}

func (r *chargeRepository) ListPendingPastDue(ctx context.Context, tenantID string) ([]*charge.Charge, error) {
	now := time.Now()
	filter := bson.M{
		"tenant_id": tenantID,
		"status":    string(charge.StatusPending),
		"due_date":  bson.M{"$lt": now},
	}
	opts := options.Find().SetSort(bson.M{"due_date": 1})
	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, fmt.Errorf("failed to list pending past due charges: %w", err)
	}
	defer cursor.Close(ctx)
	var models []*ChargeModel
	if err := cursor.All(ctx, &models); err != nil {
		return nil, fmt.Errorf("failed to decode charges: %w", err)
	}
	var charges []*charge.Charge
	for _, m := range models {
		charges = append(charges, fromChargeModel(m))
	}
	return charges, nil
}

func (r *chargeRepository) AgingReport(ctx context.Context, tenantID string) ([]charge.AgingBucket, error) {
	now := time.Now()
	pipeline := bson.A{
		bson.M{"$match": bson.M{
			"tenant_id": tenantID,
			"status":    bson.M{"$in": []string{string(charge.StatusOverdue), string(charge.StatusPending)}},
			"due_date":  bson.M{"$lt": now},
		}},
		bson.M{"$addFields": bson.M{
			"days_overdue": bson.M{
				"$dateDiff": bson.M{
					"startDate": "$due_date",
					"endDate":   now,
					"unit":      "day",
				},
			},
		}},
		bson.M{"$bucket": bson.M{
			"groupBy":    "$days_overdue",
			"boundaries": []int{0, 31, 61, 91, 181, 366, 99999},
			"default":    99999,
			"output": bson.M{
				"count":      bson.M{"$sum": 1},
				"total_debt": bson.M{"$sum": "$total_amount"},
			},
		}},
	}

	cursor, err := r.collection.Aggregate(ctx, pipeline)
	if err != nil {
		return nil, fmt.Errorf("failed to generate aging report: %w", err)
	}
	defer cursor.Close(ctx)

	type bucketResult struct {
		ID        interface{} `bson:"_id"`
		Count     int         `bson:"count"`
		TotalDebt float64     `bson:"total_debt"`
	}

	var results []bucketResult
	if err := cursor.All(ctx, &results); err != nil {
		return nil, fmt.Errorf("failed to decode aging report: %w", err)
	}

	labels := map[int]string{
		0:     "1-30 dias",
		31:    "31-60 dias",
		61:    "61-90 dias",
		91:    "91-180 dias",
		181:   "181-365 dias",
		366:   "365+ dias",
		99999: "Outros",
	}
	maxDays := map[int]int{
		0: 30, 31: 60, 61: 90, 91: 180, 181: 365, 366: 9999, 99999: 9999,
	}

	buckets := make([]charge.AgingBucket, 0, len(results))
	for _, r := range results {
		minDays := 0
		switch v := r.ID.(type) {
		case int32:
			minDays = int(v)
		case int64:
			minDays = int(v)
		case float64:
			minDays = int(v)
		}
		label, ok := labels[minDays]
		if !ok {
			label = "Outros"
		}
		md, ok := maxDays[minDays]
		if !ok {
			md = 9999
		}
		buckets = append(buckets, charge.AgingBucket{
			Label:     label,
			MinDays:   minDays,
			MaxDays:   md,
			Count:     r.Count,
			TotalDebt: r.TotalDebt,
		})
	}
	return buckets, nil
}

func (r *chargeRepository) GetDelinquencyStats(ctx context.Context, tenantID string) (*charge.DelinquencyStats, error) {
	now := time.Now()

	// Count overdue charges and sum debt
	pipeline := bson.A{
		bson.M{"$match": bson.M{
			"tenant_id": tenantID,
			"status":    bson.M{"$in": []string{string(charge.StatusOverdue), string(charge.StatusPending)}},
			"due_date":  bson.M{"$lt": now},
		}},
		bson.M{"$group": bson.M{
			"_id":               nil,
			"total_overdue":     bson.M{"$sum": 1},
			"total_debt_amount": bson.M{"$sum": "$total_amount"},
			"avg_debt_amount":   bson.M{"$avg": "$total_amount"},
		}},
	}

	cursor, err := r.collection.Aggregate(ctx, pipeline)
	if err != nil {
		return nil, fmt.Errorf("failed to get delinquency stats: %w", err)
	}
	defer cursor.Close(ctx)

	stats := &charge.DelinquencyStats{}
	type aggResult struct {
		TotalOverdue    int     `bson:"total_overdue"`
		TotalDebtAmount float64 `bson:"total_debt_amount"`
		AvgDebtAmount   float64 `bson:"avg_debt_amount"`
	}
	var results []aggResult
	if err := cursor.All(ctx, &results); err != nil {
		return nil, fmt.Errorf("failed to decode stats: %w", err)
	}
	if len(results) > 0 {
		stats.TotalOverdue = results[0].TotalOverdue
		stats.TotalDebtAmount = results[0].TotalDebtAmount
		stats.AverageDebtAmount = results[0].AvgDebtAmount
	}

	// Calculate average days overdue
	avgDaysPipeline := bson.A{
		bson.M{"$match": bson.M{
			"tenant_id": tenantID,
			"status":    bson.M{"$in": []string{string(charge.StatusOverdue)}},
		}},
		bson.M{"$addFields": bson.M{
			"days_overdue": bson.M{
				"$dateDiff": bson.M{
					"startDate": "$due_date",
					"endDate":   now,
					"unit":      "day",
				},
			},
		}},
		bson.M{"$group": bson.M{
			"_id":              nil,
			"avg_days_overdue": bson.M{"$avg": "$days_overdue"},
		}},
	}

	cursor2, err := r.collection.Aggregate(ctx, avgDaysPipeline)
	if err == nil {
		defer cursor2.Close(ctx)
		type avgResult struct {
			AvgDaysOverdue float64 `bson:"avg_days_overdue"`
		}
		var avgResults []avgResult
		if err := cursor2.All(ctx, &avgResults); err == nil && len(avgResults) > 0 {
			stats.AverageDaysOverdue = avgResults[0].AvgDaysOverdue
		}
	}

	// Recovery rate: paid charges that were previously overdue (from last 12 months)
	twelveMonthsAgo := now.AddDate(-1, 0, 0)
	paidFilter := bson.M{
		"tenant_id": tenantID,
		"status":    string(charge.StatusPaid),
		"paid_at":   bson.M{"$gte": twelveMonthsAgo},
		"due_date":  bson.M{"$lt": "$paid_at"},
	}
	paidCount, _ := r.collection.CountDocuments(ctx, paidFilter)

	totalOverdueEver := bson.M{
		"tenant_id": tenantID,
		"due_date":  bson.M{"$lt": now, "$gte": twelveMonthsAgo},
		"status":    bson.M{"$in": []string{string(charge.StatusOverdue), string(charge.StatusPaid)}},
	}
	totalCount, _ := r.collection.CountDocuments(ctx, totalOverdueEver)
	if totalCount > 0 {
		stats.RecoveryRate = float64(paidCount) / float64(totalCount) * 100
	}

	return stats, nil
}

func (r *chargeRepository) ListDistinctTenantIDs(ctx context.Context) ([]string, error) {
	now := time.Now()
	result := r.collection.Distinct(ctx, "tenant_id", bson.M{
		"status":   string(charge.StatusPending),
		"due_date": bson.M{"$lt": now},
	})
	var tenantIDs []string
	if err := result.Decode(&tenantIDs); err != nil {
		return nil, fmt.Errorf("failed to list distinct tenant IDs: %w", err)
	}
	return tenantIDs, nil
}
