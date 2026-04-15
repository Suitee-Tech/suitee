package repository

import (
	"context"
	"errors"
	"fmt"
	"time"
	"strings"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"

	"github.com/oginoino/toca-auth/internal/domain/account"
)

type accountRepository struct {
	collection *mongo.Collection
}

func NewAccountRepository(db *mongo.Database) account.Repository {
	return &accountRepository{
		collection: db.Collection("accounts"),
	}
}

func (r *accountRepository) Create(ctx context.Context, acc *account.Account) error {
	acc.CreatedAt = time.Now()
	acc.UpdatedAt = time.Now()

	if acc.ID == "" {
		acc.ID = bson.NewObjectID().Hex()
	}

	_, err := r.collection.InsertOne(ctx, acc)
	if err != nil {
		return fmt.Errorf("failed to create account: %w", err)
	}
	return nil
}

func (r *accountRepository) GetCompaniesByMemberID(ctx context.Context, memberID string) ([]*account.Account, error) {
	filter := bson.M{
		"type":            account.AccountTypeCompany,
		"company.members.account_id": memberID,
	}

	cursor, err := r.collection.Find(ctx, filter)
	if err != nil {
		return nil, fmt.Errorf("failed to list companies: %w", err)
	}
	defer cursor.Close(ctx)

	var accounts []*account.Account
	if err := cursor.All(ctx, &accounts); err != nil {
		return nil, fmt.Errorf("failed to decode companies: %w", err)
	}

	return accounts, nil
}

func (r *accountRepository) GetCompanyByTaxIDOrEmail(ctx context.Context, taxID, email string) (*account.Account, error) {
	filter := bson.M{
		"type": account.AccountTypeCompany,
		"$or": []bson.M{
			{"company.tax_id": taxID},
			{"company.email": email},
		},
	}

	var acc account.Account
	err := r.collection.FindOne(ctx, filter).Decode(&acc)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, fmt.Errorf("failed to get company by tax_id or email: %w", err)
	}
	return &acc, nil
}

func (r *accountRepository) GetByIndividualPhone(ctx context.Context, phone string) (*account.Account, error) {
	if phone == "" {
		return nil, nil
	}
	normalized := normalizePhone(phone)
	filter := bson.M{
		"type":             account.AccountTypeIndividual,
		"individual.phone": normalized,
	}
	var acc account.Account
	err := r.collection.FindOne(ctx, filter).Decode(&acc)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, fmt.Errorf("failed to get account by individual phone: %w", err)
	}
	return &acc, nil
}

func (r *accountRepository) GetByID(ctx context.Context, id string) (*account.Account, error) {
	var acc account.Account
	err := r.collection.FindOne(ctx, bson.M{"_id": id}).Decode(&acc)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, fmt.Errorf("failed to get account by id: %w", err)
	}
	return &acc, nil
}

func normalizePhone(phone string) string {
	p := strings.TrimSpace(phone)
	if p == "" {
		return ""
	}
	hasPlus := strings.HasPrefix(p, "+")

	digits := make([]rune, 0, len(p))
	for _, r := range p {
		if r >= '0' && r <= '9' {
			digits = append(digits, r)
		}
	}
	if len(digits) == 0 {
		return ""
	}
	if hasPlus {
		return "+" + string(digits)
	}
	return string(digits)
}

func (r *accountRepository) Update(ctx context.Context, acc *account.Account) error {
	acc.UpdatedAt = time.Now()
	filter := bson.M{"_id": acc.ID}
	
	// Convert struct to bson.M manually or use bson.Marshal
	update := bson.M{
		"$set": acc,
	}

	_, err := r.collection.UpdateOne(ctx, filter, update)
	if err != nil {
		return fmt.Errorf("failed to update account: %w", err)
	}
	return nil
}
