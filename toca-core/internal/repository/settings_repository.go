package repository

import (
	"context"
	"errors"

	"github.com/oginoino/toca-core/internal/domain/core/settings"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type companySettingsRepository struct {
	collection *mongo.Collection
}

func NewCompanySettingsRepository(db *mongo.Database) settings.CompanySettingsRepository {
	return &companySettingsRepository{
		collection: db.Collection("company_settings"),
	}
}

func (r *companySettingsRepository) GetByTenantID(ctx context.Context, tenantID string) (*settings.CompanySettings, error) {
	var s settings.CompanySettings
	err := r.collection.FindOne(ctx, bson.M{"tenant_id": tenantID}).Decode(&s)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, err
	}
	return &s, nil
}

func (r *companySettingsRepository) Upsert(ctx context.Context, s *settings.CompanySettings) error {
	filter := bson.M{"tenant_id": s.TenantID}
	
	// Create a document without the _id field to prevent immutable field errors
	updateDoc := bson.M{
		"tenant_id": s.TenantID,
		"creci": s.CRECI,
		"website": s.Website,
		"horario_abertura": s.OpeningHours,
		"horario_fechamento": s.ClosingHours,
		"dias_operacao": s.OperatingDays,
		"logo_url": s.LogoURL,
		"currency": s.Currency,
		"auto_save": s.AutoSave,
		"compact_tables": s.CompactTables,
	}
	
	update := bson.M{"$set": updateDoc}
	opts := options.UpdateOne().SetUpsert(true)

	_, err := r.collection.UpdateOne(ctx, filter, update, opts)
	return err
}
