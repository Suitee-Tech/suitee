package mongodb

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type RouletteRepository struct {
	collection *mongo.Collection
}

func NewRouletteRepository(db *mongo.Database) *RouletteRepository {
	return &RouletteRepository{
		collection: db.Collection("roulette_configs"),
	}
}

func (r *RouletteRepository) GetConfig(ctx context.Context, tenantID string) (*lead.RouletteConfig, error) {
	var config lead.RouletteConfig
	err := r.collection.FindOne(ctx, bson.M{"tenant_id": tenantID}).Decode(&config)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			// Return default config if not found
			return &lead.RouletteConfig{
				TenantID:      tenantID,
				Enabled:       false,
				ActiveBrokers: []string{},
				LastIndex:     -1,
				UpdatedAt:     time.Now(),
				DistMethod:    lead.DistMethodSequential,
				StageBrokerPools: map[string][]string{},
				StageLastIndex:   map[string]int{},
			}, nil
		}
		return nil, err
	}

	// Backward-compatible defaults (caso o doc antigo não tenha esses campos)
	if config.DistMethod == "" {
		config.DistMethod = lead.DistMethodSequential
	}
	if config.StageBrokerPools == nil {
		config.StageBrokerPools = map[string][]string{}
	}
	if config.StageLastIndex == nil {
		config.StageLastIndex = map[string]int{}
	}

	return &config, nil
}

func (r *RouletteRepository) UpdateConfig(ctx context.Context, config *lead.RouletteConfig) error {
	config.UpdatedAt = time.Now()
	filter := bson.M{"tenant_id": config.TenantID}
	update := bson.M{"$set": config}
	opts := options.UpdateOne().SetUpsert(true)

	_, err := r.collection.UpdateOne(ctx, filter, update, opts)
	return err
}

func (r *RouletteRepository) getPool(config *lead.RouletteConfig, stage string) []string {
	if config == nil {
		return nil
	}
	// Pool por etapa (ex.: status do lead). Se vazio, cai no fallback.
	if stage != "" && config.StageBrokerPools != nil {
		if pool, ok := config.StageBrokerPools[stage]; ok && len(pool) > 0 {
			return pool
		}
	}
	return config.ActiveBrokers
}

func (r *RouletteRepository) getCurrentIndex(config *lead.RouletteConfig, stage string) int {
	if config == nil {
		return -1
	}
	if stage != "" {
		if config.StageLastIndex != nil {
			if v, ok := config.StageLastIndex[stage]; ok {
				return v
			}
		}
		return -1
	}
	return config.LastIndex
}

// SetIndexCAS atualiza o ponteiro (last_index ou stage_last_index.<stage>) de forma otimista.
// Retorna true quando conseguiu atualizar; false quando o ponteiro mudou e é necessário retry.
func (r *RouletteRepository) SetIndexCAS(ctx context.Context, tenantID string, stage string, expected int, next int) (bool, error) {
	now := time.Now()

	filter := bson.M{"tenant_id": tenantID}
	set := bson.M{"updated_at": now}

	if stage != "" {
		field := fmt.Sprintf("stage_last_index.%s", stage)
		// Se expected=-1, aceitamos campo inexistente OU = -1
		if expected == -1 {
			filter["$or"] = []bson.M{
				{field: bson.M{"$exists": false}},
				{field: -1},
			}
		} else {
			filter[field] = expected
		}
		set[field] = next
	} else {
		if expected == -1 {
			filter["$or"] = []bson.M{
				{"last_index": bson.M{"$exists": false}},
				{"last_index": -1},
			}
		} else {
			filter["last_index"] = expected
		}
		set["last_index"] = next
	}

	res, err := r.collection.UpdateOne(ctx, filter, bson.M{"$set": set})
	if err != nil {
		return false, err
	}
	return res.MatchedCount == 1, nil
}

func (r *RouletteRepository) ListEnabledTenantIDs(ctx context.Context) ([]string, error) {
	cursor, err := r.collection.Find(ctx, bson.M{"enabled": true}, options.Find().SetProjection(bson.M{"tenant_id": 1}))
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	var docs []struct {
		TenantID string `bson:"tenant_id"`
	}
	if err := cursor.All(ctx, &docs); err != nil {
		return nil, err
	}

	out := make([]string, 0, len(docs))
	for _, d := range docs {
		if d.TenantID != "" {
			out = append(out, d.TenantID)
		}
	}
	return out, nil
}

// NextBroker retorna o próximo corretor no round-robin.
// stage é tipicamente o status do lead (ex.: "NEW", "QUALIFIED"...).
func (r *RouletteRepository) NextBroker(ctx context.Context, tenantID string, stage string) (string, error) {
	// Implementação com retry otimista (evita concorrência quebrar o round-robin).
	for attempt := 0; attempt < 5; attempt++ {
		var config lead.RouletteConfig
		err := r.collection.FindOne(ctx, bson.M{"tenant_id": tenantID}).Decode(&config)
		if err != nil {
			if errors.Is(err, mongo.ErrNoDocuments) {
				return "", nil
			}
			return "", err
		}

		if !config.Enabled {
			return "", nil
		}

		pool := r.getPool(&config, stage)
		if len(pool) == 0 {
			return "", nil
		}

		currentIndex := r.getCurrentIndex(&config, stage)
		nextIndex := (currentIndex + 1) % len(pool)
		brokerID := pool[nextIndex]

		ok, err := r.SetIndexCAS(ctx, tenantID, stage, currentIndex, nextIndex)
		if err != nil {
			return "", err
		}
		if ok {
			return brokerID, nil
		}

		// Alguém atualizou antes; retry
	}
	return "", nil
}
