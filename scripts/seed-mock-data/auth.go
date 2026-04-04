package main

import (
	"context"
	"fmt"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"golang.org/x/crypto/bcrypt"
)

func seedAuth(ctx context.Context, db *mongo.Database) {
	fmt.Println("\nSeeding toca-auth...")

	now := time.Now()

	// Hash password "mock123"
	hash, _ := bcrypt.GenerateFromPassword([]byte("mock123"), bcrypt.DefaultCost)
	passwordHash := string(hash)

	// Accounts
	accounts := []interface{}{
		bson.M{
			"_id":  AccountAdmin,
			"type": "individual",
			"individual": bson.M{
				"_id":        AccountAdmin,
				"firstname":  "Carlos",
				"lastname":   "Silva",
				"fullname":   "Carlos Silva",
				"email":      "admin@mock.toca.dev",
				"role":       "admin",
				"is_active":  true,
				"phone":      "(11) 99999-0001",
				"bio":        "Administrador da Toca Imobiliária",
				"avatar_url": "https://randomuser.me/api/portraits/men/50.jpg",
			},
			"created_at": now,
			"updated_at": now,
		},
		bson.M{
			"_id":  AccountBroker1,
			"type": "individual",
			"individual": bson.M{
				"_id":        AccountBroker1,
				"firstname":  "Ana",
				"lastname":   "Oliveira",
				"fullname":   "Ana Oliveira",
				"email":      "ana@mock.toca.dev",
				"role":       "broker",
				"is_active":  true,
				"phone":      "(11) 99999-0002",
				"bio":        "Corretora especializada em imóveis de alto padrão",
				"avatar_url": "https://randomuser.me/api/portraits/women/44.jpg",
			},
			"created_at": now,
			"updated_at": now,
		},
		bson.M{
			"_id":  AccountBroker2,
			"type": "individual",
			"individual": bson.M{
				"_id":        AccountBroker2,
				"firstname":  "Pedro",
				"lastname":   "Santos",
				"fullname":   "Pedro Santos",
				"email":      "pedro@mock.toca.dev",
				"role":       "broker",
				"is_active":  true,
				"phone":      "(11) 99999-0003",
				"bio":        "Corretor com foco em locação comercial",
				"avatar_url": "https://randomuser.me/api/portraits/men/45.jpg",
			},
			"created_at": now,
			"updated_at": now,
		},
		bson.M{
			"_id":  AccountBroker3,
			"type": "individual",
			"individual": bson.M{
				"_id":        AccountBroker3,
				"firstname":  "Mariana",
				"lastname":   "Costa",
				"fullname":   "Mariana Costa",
				"email":      "mariana@mock.toca.dev",
				"role":       "broker",
				"is_active":  true,
				"phone":      "(11) 99999-0004",
				"bio":        "Corretora especializada em lançamentos",
				"avatar_url": "https://randomuser.me/api/portraits/women/46.jpg",
			},
			"created_at": now,
			"updated_at": now,
		},
		bson.M{
			"_id":  AccountCompany,
			"type": "company",
			"company": bson.M{
				"_id":        AccountCompany,
				"name":       "Toca Imobiliária",
				"legal_name": "Toca Imobiliária LTDA",
				"tax_id":     "12.345.678/0001-90",
				"email":      "contato@mock.toca.dev",
				"phone":      "(11) 3333-0001",
				"address": bson.M{
					"street":     "Rua Augusta",
					"number":     "1500",
					"complement": "Sala 301",
					"district":   "Consolação",
					"city":       "São Paulo",
					"state":      "SP",
					"zip_code":   "01304-001",
				},
				"type":      "real_estate",
				"is_active": true,
				"owner_id":  AccountAdmin,
				"members": []bson.M{
					{"account_id": AccountAdmin, "profile": "admin"},
					{"account_id": AccountBroker1, "profile": "corretor"},
					{"account_id": AccountBroker2, "profile": "corretor"},
					{"account_id": AccountBroker3, "profile": "corretor"},
				},
			},
			"created_at": now,
			"updated_at": now,
		},
	}
	insertMany(ctx, db, "accounts", accounts)

	// Credentials
	credentials := []interface{}{
		bson.M{
			"_id":           "cred-admin-mock",
			"account_id":    AccountAdmin,
			"email":         "admin@mock.toca.dev",
			"password_hash": passwordHash,
			"is_verified":   true,
			"role":          "admin",
			"created_at":    now,
			"updated_at":    now,
		},
		bson.M{
			"_id":           "cred-broker1-mock",
			"account_id":    AccountBroker1,
			"email":         "ana@mock.toca.dev",
			"password_hash": passwordHash,
			"is_verified":   true,
			"role":          "broker",
			"created_at":    now,
			"updated_at":    now,
		},
		bson.M{
			"_id":           "cred-broker2-mock",
			"account_id":    AccountBroker2,
			"email":         "pedro@mock.toca.dev",
			"password_hash": passwordHash,
			"is_verified":   true,
			"role":          "broker",
			"created_at":    now,
			"updated_at":    now,
		},
		bson.M{
			"_id":           "cred-broker3-mock",
			"account_id":    AccountBroker3,
			"email":         "mariana@mock.toca.dev",
			"password_hash": passwordHash,
			"is_verified":   true,
			"role":          "broker",
			"created_at":    now,
			"updated_at":    now,
		},
	}
	insertMany(ctx, db, "credentials", credentials)

	// Invitations
	invitations := []interface{}{
		bson.M{
			"_id":        "inv-mock-001",
			"email":      "novo.corretor@mock.toca.dev",
			"company_id": AccountCompany,
			"role":       "broker",
			"status":     "pending",
			"token":      "mock-invitation-token-001",
			"created_by": AccountAdmin,
			"created_at": now,
			"expires_at": now.Add(72 * time.Hour),
		},
		bson.M{
			"_id":        "inv-mock-002",
			"email":      "assistente@mock.toca.dev",
			"company_id": AccountCompany,
			"role":       "assistant",
			"status":     "pending",
			"token":      "mock-invitation-token-002",
			"created_by": AccountAdmin,
			"created_at": now,
			"expires_at": now.Add(72 * time.Hour),
		},
	}
	insertMany(ctx, db, "invitations", invitations)
}
