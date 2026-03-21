package repository

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/oginoino/toca-core/internal/domain/core/address"
	"github.com/oginoino/toca-core/internal/domain/core/property"
	"github.com/oginoino/toca-core/internal/repository/models"
	"github.com/oginoino/toca/pkg/database"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type PropertyRepository interface {
	Create(ctx context.Context, p *property.Property) error
	GetByID(ctx context.Context, id, tenantID string) (*property.Property, error)
	GetByIDs(ctx context.Context, ids []string, tenantID string) ([]*property.Property, error)
	GetAll(ctx context.Context, filter property.PropertyFilter) ([]*property.Property, int64, error)
	Update(ctx context.Context, p *property.Property) error
	Delete(ctx context.Context, id, tenantID string) error
}

type mongoPropertyRepository struct {
	db         *mongo.Database
	collection *mongo.Collection
}

func NewPropertyRepository(db *mongo.Database) PropertyRepository {
	return &mongoPropertyRepository{
		db:         db,
		collection: db.Collection("properties"),
	}
}

func (r *mongoPropertyRepository) Create(ctx context.Context, p *property.Property) error {
	if p.ID == "" {
		p.ID = bson.NewObjectID().Hex()
	}
	if p.TenantID == "" {
		return errors.New("tenant_id is required")
	}

	if p.DisplayID == "" {
		seqName := "property"
		if p.TenantID != "" {
			seqName = p.TenantID + "_property"
		}
		seq, err := database.NextSequence(ctx, r.db, seqName)
		if err == nil {
			p.DisplayID = fmt.Sprintf("PR-%04d", seq)
		}
	}

	model := toModel(p)
	model.CreatedAt = time.Now()
	model.UpdatedAt = time.Now()

	_, err := r.collection.InsertOne(ctx, model)
	return err
}

func (r *mongoPropertyRepository) GetByID(ctx context.Context, id, tenantID string) (*property.Property, error) {
	var model models.PropertyModel
	filter := bson.M{"_id": id}
	if tenantID != "" {
		filter["tenant_id"] = tenantID
	}

	err := r.collection.FindOne(ctx, filter).Decode(&model)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, errors.New("property not found")
		}
		return nil, err
	}
	return toDomain(&model), nil
}

func (r *mongoPropertyRepository) GetByIDs(ctx context.Context, ids []string, tenantID string) ([]*property.Property, error) {
	if len(ids) == 0 {
		return []*property.Property{}, nil
	}

	filter := bson.M{"_id": bson.M{"$in": ids}}
	if tenantID != "" {
		filter["tenant_id"] = tenantID
	}

	cursor, err := r.collection.Find(ctx, filter)
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	var propertyModels []*models.PropertyModel
	if err = cursor.All(ctx, &propertyModels); err != nil {
		return nil, err
	}

	properties := make([]*property.Property, len(propertyModels))
	for i, model := range propertyModels {
		properties[i] = toDomain(model)
	}

	return properties, nil
}

func (r *mongoPropertyRepository) GetAll(ctx context.Context, filter property.PropertyFilter) ([]*property.Property, int64, error) {
	query := bson.M{}

	if filter.TenantID != "" {
		query["tenant_id"] = filter.TenantID
	}

	if filter.Query != "" {
		query["$or"] = []bson.M{
			{"title": bson.M{"$regex": filter.Query, "$options": "i"}},
			{"description": bson.M{"$regex": filter.Query, "$options": "i"}},
			{"address.formatted_address": bson.M{"$regex": filter.Query, "$options": "i"}},
		}
	}

	if filter.Status != "" {
		query["status"] = filter.Status
	}

	if filter.PropertyType != "" {
		query["property_type"] = filter.PropertyType
	}

	if filter.ListingType != "" {
		switch filter.ListingType {
		case "sale":
			query["areas.sale_price"] = bson.M{"$gt": 0}
		case "rent":
			query["areas.rental_price"] = bson.M{"$gt": 0}
		}
	}

	if filter.AvailableFor != "" {
		query["available_for"] = filter.AvailableFor
	}

	if filter.OwnerID != "" {
		query["$or"] = []bson.M{
			{"owner.id": filter.OwnerID},
			{"owners.id": filter.OwnerID},
		}
	}

	if filter.CapturingBrokerID != "" {
		query["$or"] = []bson.M{
			{"broker.id": filter.CapturingBrokerID},
			{"capturing_brokers.id": filter.CapturingBrokerID},
		}
	}

	if filter.InterestedLeadID != "" {
		query["interested_leads.lead_id"] = filter.InterestedLeadID
	}

	if filter.PartnershipPortfolio != nil {
		query["partnership_portfolio"] = *filter.PartnershipPortfolio
	}

	// Price filters
	if filter.MinPrice != nil || filter.MaxPrice != nil {
		priceFilter := bson.M{}
		if filter.MinPrice != nil {
			priceFilter["$gte"] = *filter.MinPrice
		}
		if filter.MaxPrice != nil {
			priceFilter["$lte"] = *filter.MaxPrice
		}
		// Assuming we filter on SalePrice if ListingType is sale, or RentPrice otherwise.
		// Since filter.ListingType is optional, this is tricky.
		// For simplicity, we'll check SalePrice first or both.
		// A better approach would be specific min/max for rent vs sale, but let's assume generic "price"
		// maps to current listing type context.
		// For now, let's filter on SalePrice.current_amount OR RentPrice.current_amount
		switch filter.ListingType {
		case property.ListingTypeRent:
			query["pricing.rent_price.current_amount"] = priceFilter
		case property.ListingTypeSale:
			query["pricing.sale_price.current_amount"] = priceFilter
		default:
			// If no listing type, filter on either
			query["$or"] = []bson.M{
				{"pricing.sale_price.current_amount": priceFilter},
				{"pricing.rent_price.current_amount": priceFilter},
			}
		}
	}

	if filter.MinBedrooms != nil {
		query["features.bedrooms"] = bson.M{"$gte": *filter.MinBedrooms}
	}

	if filter.MinBathrooms != nil {
		query["features.bathrooms"] = bson.M{"$gte": *filter.MinBathrooms}
	}

	if filter.MinArea != nil {
		query["areas.total_area_m2"] = bson.M{"$gte": *filter.MinArea}
	}
	if filter.MaxArea != nil {
		query["areas.total_area_m2"] = bson.M{"$lte": *filter.MaxArea}
	}

	opts := options.Find().
		SetLimit(filter.Limit).
		SetSkip(filter.Offset).
		SetSort(bson.M{"created_at": -1})

	cursor, err := r.collection.Find(ctx, query, opts)
	if err != nil {
		return nil, 0, err
	}
	defer cursor.Close(ctx)

	var propertyModels []*models.PropertyModel
	if err = cursor.All(ctx, &propertyModels); err != nil {
		return nil, 0, err
	}

	properties := make([]*property.Property, len(propertyModels))
	for i, model := range propertyModels {
		properties[i] = toDomain(model)
	}

	total, err := r.collection.CountDocuments(ctx, query)
	if err != nil {
		return nil, 0, err
	}

	return properties, total, nil
}

func (r *mongoPropertyRepository) Update(ctx context.Context, p *property.Property) error {
	model := toModel(p)
	model.UpdatedAt = time.Now()

	filter := bson.M{"_id": p.ID}
	if p.TenantID != "" {
		filter["tenant_id"] = p.TenantID
	}

	update := bson.M{"$set": model}

	result, err := r.collection.UpdateOne(ctx, filter, update)
	if err != nil {
		return err
	}

	if result.MatchedCount == 0 {
		return errors.New("property not found or access denied")
	}

	return nil
}

func (r *mongoPropertyRepository) Delete(ctx context.Context, id, tenantID string) error {
	filter := bson.M{"_id": id}
	if tenantID != "" {
		filter["tenant_id"] = tenantID
	}

	result, err := r.collection.DeleteOne(ctx, filter)
	if err != nil {
		return err
	}

	if result.DeletedCount == 0 {
		return errors.New("property not found or access denied")
	}

	return nil
}

// Helpers to convert between domain and model
func toModel(p *property.Property) *models.PropertyModel {
	return &models.PropertyModel{
		ID:                p.ID,
		DisplayID:         p.DisplayID,
		ExternalID:        p.ExternalID,
		Title:             p.Title,
		Description:       p.Description,
		Status:            p.Status,
		PublicationStatus: p.PublicationStatus,
		PropertyType:      p.PropertyType,
		ListingType:       p.ListingType,
		Condition:         p.Condition,
		Address: models.AddressModel{
			Street:           p.Address.Street,
			Number:           p.Address.Number,
			Complement:       p.Address.Complement,
			Neighborhood:     p.Address.Neighborhood,
			District:         p.Address.District,
			City:             p.Address.City,
			State:            p.Address.State,
			StateCode:        p.Address.StateCode,
			PostalCode:       p.Address.PostalCode,
			Country:          p.Address.Country,
			CountryCode:      p.Address.CountryCode,
			IsVerified:       p.Address.IsVerified,
			Longitude:        p.Address.Longitude,
			Latitude:         p.Address.Latitude,
			FormattedAddress: p.Address.FormattedAddress,
			ReferencePoint:   p.Address.ReferencePoint,
		},
		Pricing: models.PricingModel{
			SalePrice:      toMoneyModel(p.Pricing.SalePrice),
			RentPrice:      toMoneyModel(p.Pricing.RentPrice),
			CondominiumFee: toMoneyModel(p.Pricing.CondominiumFee),
			PropertyTax:    toMoneyModel(p.Pricing.PropertyTax),
		},
		Areas: models.AreasModel{
			TotalAreaM2:  p.Areas.TotalAreaM2,
			UsableAreaM2: p.Areas.UsableAreaM2,
			LandAreaM2:   p.Areas.LandAreaM2,
			BuiltAreaM2:  p.Areas.BuiltAreaM2,
		},
		Features: models.FeaturesModel{
			Bedrooms:      p.Features.Bedrooms,
			Bathrooms:     p.Features.Bathrooms,
			Suites:        p.Features.Suites,
			ParkingSpaces: p.Features.ParkingSpaces,
			Floors:        p.Features.Floors,
			FloorNumber:   p.Features.FloorNumber,
			HasElevator:   p.Features.HasElevator,
			Furnished:     p.Features.Furnished,
			PetsAllowed:   p.Features.PetsAllowed,
		},
		Amenities: p.Amenities,
		Media: models.MediaModel{
			Images: toImagesModel(p.Media.Images),
			Videos: toVideosModel(p.Media.Videos),
			Tours:  toToursModel(p.Media.VirtualTours),
		},
		Legal: models.LegalModel{
			RegistrationNumber: p.Legal.RegistrationNumber,
			NotaryOffice:       p.Legal.NotaryOffice,
			DeedStatus:         p.Legal.DeedStatus,
		},
		Owner: models.OwnerModel{
			ID:         p.Owner.ID,
			Type:       p.Owner.Type,
			Percentage: p.Owner.Percentage,
			Since:      p.Owner.Since,
		},
		Broker: models.BrokerModel{
			ID:    p.Broker.ID,
			Creci: p.Broker.Creci,
		},
		Company: models.CompanyModel{
			ID:             p.Company.ID,
			BusinessUnitID: p.Company.BusinessUnitID,
			DivisionID:     p.Company.DivisionID,
		},
		Owners:                   toOwnerModels(p.Owners),
		CapturingBrokers:         toCapturingBrokerModels(p.CapturingBrokers),
		AvailableFor:             p.AvailableFor,
		IntermediationContractID: p.IntermediationContractID,
		ActiveDealID:             p.ActiveDealID,
		InterestedLeads:          toInterestedLeadModels(p.InterestedLeads),
		PartnershipPortfolio:     p.PartnershipPortfolio,
		Tags:                     p.Tags,
		TenantID:                 p.TenantID,
	}
}

func toDomain(m *models.PropertyModel) *property.Property {
	return &property.Property{
		ID:                m.ID,
		DisplayID:         m.DisplayID,
		ExternalID:        m.ExternalID,
		Title:             m.Title,
		Description:       m.Description,
		Status:            m.Status,
		PublicationStatus: m.PublicationStatus,
		PropertyType:      m.PropertyType,
		ListingType:       m.ListingType,
		Condition:         m.Condition,
		Address: address.Address{
			Street:           m.Address.Street,
			Number:           m.Address.Number,
			Complement:       m.Address.Complement,
			Neighborhood:     m.Address.Neighborhood,
			District:         m.Address.District,
			City:             m.Address.City,
			State:            m.Address.State,
			StateCode:        m.Address.StateCode,
			PostalCode:       m.Address.PostalCode,
			Country:          m.Address.Country,
			CountryCode:      m.Address.CountryCode,
			IsVerified:       m.Address.IsVerified,
			Longitude:        m.Address.Longitude,
			Latitude:         m.Address.Latitude,
			FormattedAddress: m.Address.FormattedAddress,
			ReferencePoint:   m.Address.ReferencePoint,
		},
		Pricing: property.Pricing{
			SalePrice:      toMoneyDomain(m.Pricing.SalePrice),
			RentPrice:      toMoneyDomain(m.Pricing.RentPrice),
			CondominiumFee: toMoneyDomain(m.Pricing.CondominiumFee),
			PropertyTax:    toMoneyDomain(m.Pricing.PropertyTax),
		},
		Areas: property.Areas{
			TotalAreaM2:  m.Areas.TotalAreaM2,
			UsableAreaM2: m.Areas.UsableAreaM2,
			LandAreaM2:   m.Areas.LandAreaM2,
			BuiltAreaM2:  m.Areas.BuiltAreaM2,
		},
		Features: property.Features{
			Bedrooms:      m.Features.Bedrooms,
			Bathrooms:     m.Features.Bathrooms,
			Suites:        m.Features.Suites,
			ParkingSpaces: m.Features.ParkingSpaces,
			Floors:        m.Features.Floors,
			FloorNumber:   m.Features.FloorNumber,
			HasElevator:   m.Features.HasElevator,
			Furnished:     m.Features.Furnished,
			PetsAllowed:   m.Features.PetsAllowed,
		},
		Amenities: m.Amenities,
		Media: property.Media{
			Images:       toImagesDomain(m.Media.Images),
			Videos:       toVideosDomain(m.Media.Videos),
			VirtualTours: toToursDomain(m.Media.Tours),
		},
		Legal: property.Legal{
			RegistrationNumber: m.Legal.RegistrationNumber,
			NotaryOffice:       m.Legal.NotaryOffice,
			DeedStatus:         m.Legal.DeedStatus,
		},
		Owner: property.OwnerRef{
			ID:         m.Owner.ID,
			Type:       m.Owner.Type,
			Percentage: m.Owner.Percentage,
			Since:      m.Owner.Since,
		},
		Broker: property.BrokerRef{
			ID:    m.Broker.ID,
			Creci: m.Broker.Creci,
		},
		Company: property.CompanyRef{
			ID:             m.Company.ID,
			BusinessUnitID: m.Company.BusinessUnitID,
			DivisionID:     m.Company.DivisionID,
		},
		Owners:                   toOwnerDomains(m.Owners),
		CapturingBrokers:         toCapturingBrokerDomains(m.CapturingBrokers),
		AvailableFor:             m.AvailableFor,
		IntermediationContractID: m.IntermediationContractID,
		ActiveDealID:             m.ActiveDealID,
		InterestedLeads:          toInterestedLeadDomains(m.InterestedLeads),
		PartnershipPortfolio:     m.PartnershipPortfolio,
		Tags:                     m.Tags,
		TenantID:                 m.TenantID,
	}
}

// Conversion helpers for new multi-reference types

func toOwnerModels(owners []property.OwnerRef) []models.OwnerModel {
	if owners == nil {
		return nil
	}
	result := make([]models.OwnerModel, len(owners))
	for i, o := range owners {
		result[i] = models.OwnerModel{
			ID:         o.ID,
			Type:       o.Type,
			Percentage: o.Percentage,
			Since:      o.Since,
		}
	}
	return result
}

func toOwnerDomains(ms []models.OwnerModel) []property.OwnerRef {
	if ms == nil {
		return nil
	}
	result := make([]property.OwnerRef, len(ms))
	for i, m := range ms {
		result[i] = property.OwnerRef{
			ID:         m.ID,
			Type:       m.Type,
			Percentage: m.Percentage,
			Since:      m.Since,
		}
	}
	return result
}

func toCapturingBrokerModels(brokers []property.CapturingBrokerRef) []models.CapturingBrokerModel {
	if brokers == nil {
		return nil
	}
	result := make([]models.CapturingBrokerModel, len(brokers))
	for i, b := range brokers {
		result[i] = models.CapturingBrokerModel{
			ID:         b.ID,
			Creci:      b.Creci,
			Role:       string(b.Role),
			CapturedAt: b.CapturedAt,
		}
	}
	return result
}

func toCapturingBrokerDomains(ms []models.CapturingBrokerModel) []property.CapturingBrokerRef {
	if ms == nil {
		return nil
	}
	result := make([]property.CapturingBrokerRef, len(ms))
	for i, m := range ms {
		result[i] = property.CapturingBrokerRef{
			ID:         m.ID,
			Creci:      m.Creci,
			Role:       property.BrokerRole(m.Role),
			CapturedAt: m.CapturedAt,
		}
	}
	return result
}

func toInterestedLeadModels(leads []property.InterestedLeadRef) []models.InterestedLeadModel {
	if leads == nil {
		return nil
	}
	result := make([]models.InterestedLeadModel, len(leads))
	for i, l := range leads {
		result[i] = models.InterestedLeadModel{
			LeadID:       l.LeadID,
			InterestedAt: l.InterestedAt,
			Source:       l.Source,
		}
	}
	return result
}

func toInterestedLeadDomains(ms []models.InterestedLeadModel) []property.InterestedLeadRef {
	if ms == nil {
		return nil
	}
	result := make([]property.InterestedLeadRef, len(ms))
	for i, m := range ms {
		result[i] = property.InterestedLeadRef{
			LeadID:       m.LeadID,
			InterestedAt: m.InterestedAt,
			Source:       m.Source,
		}
	}
	return result
}

func toMoneyModel(m *property.Money) *models.MoneyModel {
	if m == nil {
		return nil
	}
	return &models.MoneyModel{
		OriginalAmount: m.OriginalAmount,
		CurrentAmount:  m.CurrentAmount,
		Currency:       m.Currency,
	}
}

func toMoneyDomain(m *models.MoneyModel) *property.Money {
	if m == nil {
		return nil
	}
	return &property.Money{
		OriginalAmount: m.OriginalAmount,
		CurrentAmount:  m.CurrentAmount,
		Currency:       m.Currency,
	}
}

func toImagesModel(images []property.Image) []models.ImageModel {
	if images == nil {
		return nil
	}
	result := make([]models.ImageModel, len(images))
	for i, img := range images {
		result[i] = models.ImageModel{
			URL:         img.URL,
			Description: img.Description,
			Order:       img.Order,
		}
	}
	return result
}

func toImagesDomain(models []models.ImageModel) []property.Image {
	if models == nil {
		return nil
	}
	result := make([]property.Image, len(models))
	for i, m := range models {
		result[i] = property.Image{
			URL:         m.URL,
			Description: m.Description,
			Order:       m.Order,
		}
	}
	return result
}

func toVideosModel(videos []property.Video) []models.VideoModel {
	if videos == nil {
		return nil
	}
	result := make([]models.VideoModel, len(videos))
	for i, vid := range videos {
		result[i] = models.VideoModel{
			URL:      vid.URL,
			Platform: vid.Platform,
		}
	}
	return result
}

func toVideosDomain(models []models.VideoModel) []property.Video {
	if models == nil {
		return nil
	}
	result := make([]property.Video, len(models))
	for i, m := range models {
		result[i] = property.Video{
			URL:      m.URL,
			Platform: m.Platform,
		}
	}
	return result
}

func toToursModel(tours []property.VirtualTour) []models.TourModel {
	if tours == nil {
		return nil
	}
	result := make([]models.TourModel, len(tours))
	for i, tour := range tours {
		result[i] = models.TourModel{
			URL: tour.URL,
		}
	}
	return result
}

func toToursDomain(models []models.TourModel) []property.VirtualTour {
	if models == nil {
		return nil
	}
	result := make([]property.VirtualTour, len(models))
	for i, m := range models {
		result[i] = property.VirtualTour{
			URL: m.URL,
		}
	}
	return result
}
