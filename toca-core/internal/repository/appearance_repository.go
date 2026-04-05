package repository

import (
	"context"
	"errors"

	"github.com/oginoino/toca-core/internal/domain/core/settings"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type appearanceRepository struct {
	collection *mongo.Collection
}

func NewAppearanceRepository(db *mongo.Database) settings.AppearanceRepository {
	return &appearanceRepository{
		collection: db.Collection("appearance_settings"),
	}
}

func (r *appearanceRepository) GetByTenantID(ctx context.Context, tenantID string) (*settings.AppearanceSettings, error) {
	var s settings.AppearanceSettings
	err := r.collection.FindOne(ctx, bson.M{"tenant_id": tenantID}).Decode(&s)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, err
	}
	return &s, nil
}

func (r *appearanceRepository) Upsert(ctx context.Context, s *settings.AppearanceSettings) error {
	filter := bson.M{"tenant_id": s.TenantID}
	
	// Create a document without the _id field to prevent immutable field errors
	updateDoc := bson.M{
		"tenant_id": s.TenantID,
		"primary_color": s.PrimaryColor,
		"accent_color": s.AccentColor,
		"sidebar_style": s.SidebarStyle,
		"theme": s.Theme,
		"font_family": s.FontFamily,
		"show_logo_login": s.ShowLogoLogin,
		"dark_mode_enabled": s.DarkModeEnabled,
		"custom_domain": s.CustomDomain,
		"domain_verified": s.DomainVerified,
		"login_tagline": s.LoginTagline,
		"email_footer": s.EmailFooter,
	}
	
	update := bson.M{"$set": updateDoc}
	opts := options.UpdateOne().SetUpsert(true)

	_, err := r.collection.UpdateOne(ctx, filter, update, opts)
	return err
}
