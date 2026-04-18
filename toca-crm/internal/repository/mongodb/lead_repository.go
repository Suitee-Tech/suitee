package mongodb

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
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

func (r *LeadRepository) ListByAccountID(ctx context.Context, tenantID, accountID string, limit int64) ([]*lead.Lead, error) {
	filter := bson.M{"account_id": accountID}
	if tenantID != "" {
		filter["tenant_id"] = tenantID
	}
	if limit <= 0 {
		limit = 100
	}
	opts := options.Find().SetLimit(limit).SetSort(bson.M{"created_at": -1})
	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)
	out := make([]*lead.Lead, 0)
	if err := cursor.All(ctx, &out); err != nil {
		return nil, err
	}
	return out, nil
}

func (r *LeadRepository) Update(ctx context.Context, l *lead.Lead) error {
	l.UpdatedAt = time.Now()
	filter := bson.M{"_id": l.ID}
	raw, err := bson.Marshal(l)
	if err != nil {
		return err
	}
	var setDoc bson.M
	if err := bson.Unmarshal(raw, &setDoc); err != nil {
		return err
	}
	setDoc["assigned_broker_id"] = l.AssignedBrokerID
	update := bson.M{"$set": setDoc}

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

	// 1) Caminho "normal": atualizar dentro do tenant.
	//    (Mantém isolamento multi-tenant quando o lead já possui tenant_id correto.)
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
	if res.ModifiedCount > 0 {
		return true, nil
	}

	// 2) Fallback seguro: alguns leads podem ter sido criados sem tenant_id (bug/integração).
	//    Como o leadID é um UUID, podemos recuperar a consistência sem risco prático de colisão.
	//    Critério: _id bate e ainda está sem corretor.
	fallbackFilter := bson.M{
		"_id": leadID,
		"$or": []bson.M{
			{"assigned_broker_id": ""},
			{"assigned_broker_id": bson.M{"$exists": false}},
		},
		// Apenas tenta "consertar" quando tenant_id está vazio ou ausente.
		"$and": []bson.M{
			{
				"$or": []bson.M{
					{"tenant_id": ""},
					{"tenant_id": bson.M{"$exists": false}},
				},
			},
		},
	}

	fallbackUpdate := bson.M{
		"$set": bson.M{
			"assigned_broker_id": brokerID,
			"updated_at":         now,
		},
		"$push": bson.M{
			"history": hist,
		},
	}
	if tenantID != "" {
		// Repara o dado para próximos filtros/listagens/roleta.
		fallbackUpdate["$set"].(bson.M)["tenant_id"] = tenantID
	}

	res2, err := r.collection.UpdateOne(ctx, fallbackFilter, fallbackUpdate)
	if err != nil {
		return false, err
	}
	return res2.ModifiedCount > 0, nil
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

func (r *LeadRepository) List(ctx context.Context, tenantID string, limit, offset int64, status string, search string, role string, isClient *bool, brokerID string) ([]*lead.Lead, int64, error) {
	// Build filter with optional tenant ID
	filter := bson.M{}
	if tenantID != "" {
		filter["tenant_id"] = tenantID
	}

	if brokerID != "" {
		filter["assigned_broker_id"] = brokerID
	}

	// Add status filter
	if status != "" {
		filter["status"] = status
	}

	// Add search filter (name, email, phone, display_id)
	if search != "" {
		or := []bson.M{
			{"name": bson.M{"$regex": search, "$options": "i"}},
			{"email": bson.M{"$regex": search, "$options": "i"}},
			{"display_id": bson.M{"$regex": search, "$options": "i"}},
		}
		digits := make([]rune, 0, len(search))
		for _, r := range search {
			if r >= '0' && r <= '9' {
				digits = append(digits, r)
			}
		}
		if len(digits) >= 6 {
			var b strings.Builder
			for i, r := range digits {
				if i > 0 {
					b.WriteString("\\D*")
				}
				b.WriteRune(r)
			}
			or = append(or, bson.M{"phone": bson.M{"$regex": b.String()}})
		} else {
			or = append(or, bson.M{"phone": bson.M{"$regex": search, "$options": "i"}})
		}
		filter["$or"] = or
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

// ListUnassigned retorna leads do tenant ainda sem corretor atribuído.
// Usado para "bootstrap" quando a roleta é reativada e existem leads pendentes.
func (r *LeadRepository) ListUnassigned(ctx context.Context, tenantID string, limit int64) ([]*lead.Lead, error) {
	if limit <= 0 {
		limit = 100
	}

	filter := bson.M{
		"tenant_id": tenantID,
		"$or": []bson.M{
			{"assigned_broker_id": ""},
			{"assigned_broker_id": bson.M{"$exists": false}},
		},
		// Não tentar distribuir leads em status terminal
		"status": bson.M{"$nin": []string{"CONVERTED", "converted", "LOST", "lost", "DISCARDED", "discarded"}},
	}

	opts := options.Find().SetLimit(limit).SetSort(bson.M{"created_at": 1})
	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	out := make([]*lead.Lead, 0)
	if err := cursor.All(ctx, &out); err != nil {
		return nil, err
	}
	return out, nil
}

func (r *LeadRepository) CountUnassigned(ctx context.Context, tenantID string) (int64, error) {
	filter := bson.M{
		"tenant_id": tenantID,
		"$or": []bson.M{
			{"assigned_broker_id": ""},
			{"assigned_broker_id": bson.M{"$exists": false}},
		},
		"status": bson.M{"$nin": []string{"CONVERTED", "converted", "LOST", "lost", "DISCARDED", "discarded"}},
	}
	return r.collection.CountDocuments(ctx, filter)
}

func (r *LeadRepository) GetStats(ctx context.Context, tenantID string, brokerID string) (int64, map[string]int64, float64, error) {
	match := bson.M{}
	if tenantID != "" {
		match["tenant_id"] = tenantID
	}
	if brokerID != "" {
		match["assigned_broker_id"] = brokerID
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

// GetActiveLeadCountsByBroker retorna a carga (qtd de leads "ativos") por broker_id.
// Considera ativos aqueles que NÃO estão em status terminal (CONVERTED/LOST).
func (r *LeadRepository) GetActiveLeadCountsByBroker(ctx context.Context, tenantID string, brokerIDs []string) (map[string]int, error) {
	if len(brokerIDs) == 0 {
		return map[string]int{}, nil
	}

	// Status terminais que não devem contar como "ativos".
	// Mantemos versões em maiúsculas e minúsculas por compatibilidade com dados legados/seeds.
	terminal := []string{"CONVERTED", "converted", "LOST", "lost", "DISCARDED", "discarded"}

	match := bson.M{
		"tenant_id":          tenantID,
		"assigned_broker_id": bson.M{"$in": brokerIDs},
		"status":             bson.M{"$nin": terminal},
	}

	pipeline := mongo.Pipeline{
		{{Key: "$match", Value: match}},
		{{Key: "$group", Value: bson.M{
			"_id":   "$assigned_broker_id",
			"count": bson.M{"$sum": 1},
		}}},
	}

	cursor, err := r.collection.Aggregate(ctx, pipeline)
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	var results []struct {
		BrokerID string `bson:"_id"`
		Count    int    `bson:"count"`
	}
	if err := cursor.All(ctx, &results); err != nil {
		return nil, err
	}

	out := make(map[string]int, len(brokerIDs))
	for _, bid := range brokerIDs {
		out[bid] = 0
	}
	for _, r := range results {
		out[r.BrokerID] = r.Count
	}
	return out, nil
}

// ListForSLARedirect encontra leads que excederam o SLA e ainda podem ser redirecionados (por retries).
func (r *LeadRepository) ListForSLARedirect(ctx context.Context, tenantID string, statuses []string, tierID string, maxRetries int, cutoff time.Time, limit int64) ([]*lead.Lead, error) {
	if limit <= 0 {
		limit = 50
	}

	filter := bson.M{
		"tenant_id":          tenantID,
		"assigned_broker_id": bson.M{"$ne": ""},
		"status":             bson.M{"$in": statuses},
		"$or": []bson.M{
			{"last_interaction": bson.M{"$lte": cutoff}},
			{"last_interaction": bson.M{"$exists": false}, "created_at": bson.M{"$lte": cutoff}},
		},
	}

	// sla_retries.<tierID> < maxRetries  OR inexistente
	retriesField := fmt.Sprintf("sla_retries.%s", tierID)
	filter["$and"] = []bson.M{
		{
			"$or": []bson.M{
				{retriesField: bson.M{"$lt": maxRetries}},
				{retriesField: bson.M{"$exists": false}},
			},
		},
	}

	opts := options.Find().SetLimit(limit).SetSort(bson.M{"created_at": 1})
	cursor, err := r.collection.Find(ctx, filter, opts)
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	out := make([]*lead.Lead, 0)
	if err := cursor.All(ctx, &out); err != nil {
		return nil, err
	}
	return out, nil
}

// ReassignBrokerIfCurrent faz o redirecionamento somente se o lead ainda estiver atribuído ao broker esperado.
func (r *LeadRepository) ReassignBrokerIfCurrent(ctx context.Context, leadID, tenantID, expectedBrokerID, newBrokerID, tierID, details string) (bool, error) {
	now := time.Now()

	hist := lead.LeadHistory{
		ID:        uuid.New().String(),
		LeadID:    leadID,
		Action:    lead.LeadActionAssigned,
		Timestamp: now,
		Details:   details,
	}

	filter := bson.M{
		"_id":                leadID,
		"tenant_id":          tenantID,
		"assigned_broker_id": expectedBrokerID,
	}

	update := bson.M{
		"$set": bson.M{
			"assigned_broker_id": newBrokerID,
			"updated_at":         now,
		},
		"$push": bson.M{
			"history": hist,
		},
	}

	if tierID != "" {
		update["$inc"] = bson.M{
			fmt.Sprintf("sla_retries.%s", tierID): 1,
		}
	}

	res, err := r.collection.UpdateOne(ctx, filter, update)
	if err != nil {
		return false, err
	}
	return res.ModifiedCount > 0, nil
}
