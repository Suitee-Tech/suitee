package mongodb

import (
	"context"
	"errors"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
)

type PaymentRepository struct {
	collection *mongo.Collection
}

func NewPaymentRepository(db *mongo.Database) *PaymentRepository {
	return &PaymentRepository{
		collection: db.Collection("payments"),
	}
}

func (r *PaymentRepository) Create(ctx context.Context, payment *domain.Payment) error {
	payment.ID = bson.NewObjectID()
	payment.CreatedAt = time.Now()
	payment.UpdatedAt = time.Now()

	_, err := r.collection.InsertOne(ctx, payment)
	return err
}

func (r *PaymentRepository) GetByID(ctx context.Context, tenantID, id string) (*domain.Payment, error) {
	objID, err := bson.ObjectIDFromHex(id)
	if err != nil {
		return nil, err
	}

	var payment domain.Payment
	err = r.collection.FindOne(ctx, bson.M{"_id": objID, "tenant_id": tenantID}).Decode(&payment)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, errors.New("payment not found")
		}
		return nil, err
	}

	return &payment, nil
}

func (r *PaymentRepository) GetByTransactionID(ctx context.Context, tenantID, txID string) (*domain.Payment, error) {
	var payment domain.Payment
	err := r.collection.FindOne(ctx, bson.M{"transaction_id": txID, "tenant_id": tenantID}).Decode(&payment)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, errors.New("payment not found")
		}
		return nil, err
	}

	return &payment, nil
}

// FindByTransactionID finds a payment by transaction ID without tenant scoping.
// Used exclusively for external webhook callbacks where tenant context is unavailable.
func (r *PaymentRepository) FindByTransactionID(ctx context.Context, txID string) (*domain.Payment, error) {
	var payment domain.Payment
	err := r.collection.FindOne(ctx, bson.M{"transaction_id": txID}).Decode(&payment)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, errors.New("payment not found")
		}
		return nil, err
	}

	return &payment, nil
}

func (r *PaymentRepository) UpdateStatus(ctx context.Context, tenantID, id string, status domain.PaymentStatus) error {
	objID, err := bson.ObjectIDFromHex(id)
	if err != nil {
		return err
	}

	res, err := r.collection.UpdateOne(
		ctx,
		bson.M{"_id": objID, "tenant_id": tenantID},
		bson.M{"$set": bson.M{"status": status, "updated_at": timeNow()}},
	)
	if err != nil {
		return err
	}

	if res.MatchedCount == 0 {
		return errors.New("payment not found")
	}

	return nil
}

// timeNow is a helper for testing if needed
func timeNow() time.Time {
	return time.Now()
}
