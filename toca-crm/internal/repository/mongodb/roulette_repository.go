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

		if config.StageLastIndex == nil {
			config.StageLastIndex = map[string]int{}
		}

		pool := r.getPool(&config, stage)
		if len(pool) == 0 {
			return "", nil
		}

		// Índice atual (por etapa, se aplicável)
		currentIndex := config.LastIndex
		filter := bson.M{"tenant_id": tenantID, "last_index": currentIndex}
		updateSet := bson.M{"last_index": currentIndex, "updated_at": time.Now()}

		if stage != "" {
			// Para etapa, usa stage_last_index.<stage> como estado.
			if v, ok := config.StageLastIndex[stage]; ok {
				currentIndex = v
				filter = bson.M{"tenant_id": tenantID, fmt.Sprintf("stage_last_index.%s", stage): currentIndex}
			} else {
				// Se não existir ainda, consideramos -1 (primeira alocação)
				currentIndex = -1
				filter = bson.M{"tenant_id": tenantID, fmt.Sprintf("stage_last_index.%s", stage): bson.M{"$exists": false}}
			}
			updateSet = bson.M{fmt.Sprintf("stage_last_index.%s", stage): currentIndex, "updated_at": time.Now()}
		}

		nextIndex := (currentIndex + 1) % len(pool)
		brokerID := pool[nextIndex]

		// Atualiza com compare-and-set: só atualiza se o índice ainda for o mesmo
		if stage != "" {
			updateSet[fmt.Sprintf("stage_last_index.%s", stage)] = nextIndex
		} else {
			updateSet["last_index"] = nextIndex
		}

		res, err := r.collection.UpdateOne(ctx, filter, bson.M{"$set": updateSet})
		if err != nil {
			return "", err
		}
		if res.MatchedCount == 1 {
			return brokerID, nil
		}

		// Alguém atualizou antes; retry
	}
	return "", nil
}
