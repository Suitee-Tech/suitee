package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

// Database names matching docker-compose.yml
const (
	DBAuth      = "toca_auth"
	DBCore      = "toca_core"
	DBCRM       = "toca_crm"
	DBDeal      = "toca_deal"
	DBFinancial = "toca_financial"
	DBOps       = "toca_ops"
	DBCalendar  = "toca_calendar"
	DBComm      = "toca_comm"
	DBPortal    = "toca_portal"
)

func main() {
	mongoURI := flag.String("mongo-uri", "mongodb://localhost:27017", "MongoDB connection URI")
	cleanOnly := flag.Bool("clean-only", false, "Only clean mock data, do not seed")
	flag.Parse()

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	client, err := mongo.Connect(options.Client().ApplyURI(*mongoURI))
	if err != nil {
		log.Fatalf("Failed to connect to MongoDB: %v", err)
	}
	defer client.Disconnect(ctx)

	if err := client.Ping(ctx, nil); err != nil {
		log.Fatalf("Failed to ping MongoDB: %v", err)
	}
	fmt.Println("Connected to MongoDB")

	// Always clean first
	cleanMockData(ctx, client)

	if *cleanOnly {
		fmt.Println("Clean-only mode. Done.")
		return
	}

	// Seed in dependency order
	seedAuth(ctx, client.Database(DBAuth))
	seedCore(ctx, client.Database(DBCore))
	seedCRM(ctx, client.Database(DBCRM))
	seedDeal(ctx, client.Database(DBDeal))
	seedFinancial(ctx, client.Database(DBFinancial))
	seedOps(ctx, client.Database(DBOps))
	seedCalendar(ctx, client.Database(DBCalendar))
	seedComm(ctx, client.Database(DBComm))
	seedPortal(ctx, client.Database(DBPortal))

	fmt.Println("\nMock data seeded successfully!")
	fmt.Printf("Tenant ID: %s\n", TenantID)
	fmt.Println("Login: admin@mock.toca.dev / mock123")
}

func cleanMockData(ctx context.Context, client *mongo.Client) {
	fmt.Println("\nCleaning previous mock data...")

	type cleanTarget struct {
		db         string
		collection string
		filter     bson.M
	}

	targets := []cleanTarget{
		// toca-auth: no tenant_id, clean by ID pattern
		{DBAuth, "accounts", bson.M{"_id": bson.M{"$regex": "^aaa"}}},
		{DBAuth, "credentials", bson.M{"email": bson.M{"$regex": "@mock\\.toca\\.dev$"}}},
		{DBAuth, "invitations", bson.M{"email": bson.M{"$regex": "@mock\\.toca\\.dev$"}}},

		// All other services: clean by tenant_id
		{DBCore, "properties", bson.M{"tenant_id": TenantID}},
		{DBCore, "company_settings", bson.M{"tenant_id": TenantID}},
		{DBCore, "appearance_settings", bson.M{"tenant_id": TenantID}},
		{DBCore, "role_permissions", bson.M{"tenant_id": TenantID}},
		{DBCRM, "leads", bson.M{"tenant_id": TenantID}},
		{DBCRM, "brokers", bson.M{"tenant_id": TenantID}},
		{DBCRM, "roulette_configs", bson.M{"tenant_id": TenantID}},
		{DBDeal, "deals", bson.M{"tenant_id": TenantID}},
		{DBDeal, "contracts", bson.M{"tenant_id": TenantID}},
		{DBDeal, "contract_templates", bson.M{"tenant_id": TenantID}},
		{DBDeal, "documents", bson.M{"tenant_id": TenantID}},
		{DBFinancial, "charges", bson.M{"tenant_id": TenantID}},
		{DBFinancial, "commissions", bson.M{"tenant_id": TenantID}},
		{DBFinancial, "transactions", bson.M{"tenant_id": TenantID}},
		{DBFinancial, "owner_transfers", bson.M{"tenant_id": TenantID}},
		{DBFinancial, "collections", bson.M{"tenant_id": TenantID}},
		{DBOps, "maintenance_tickets", bson.M{"tenant_id": TenantID}},
		{DBOps, "keys", bson.M{"tenant_id": TenantID}},
		{DBOps, "inspections", bson.M{"tenant_id": TenantID}},
		{DBCalendar, "appointments", bson.M{"tenant_id": TenantID}},
		{DBComm, "channels", bson.M{"tenantid": TenantID}},
		{DBComm, "messages", bson.M{"tenantid": TenantID}},
		{DBComm, "templates", bson.M{"tenantid": TenantID}},
		{DBPortal, "integrations", bson.M{"tenant_id": TenantID}},
	}

	for _, t := range targets {
		res, err := client.Database(t.db).Collection(t.collection).DeleteMany(ctx, t.filter)
		if err != nil {
			log.Printf("  Warning: failed to clean %s.%s: %v", t.db, t.collection, err)
			continue
		}
		if res.DeletedCount > 0 {
			fmt.Printf("  Cleaned %d docs from %s.%s\n", res.DeletedCount, t.db, t.collection)
		}
	}
}

// insertMany is a helper that inserts documents and logs the result.
func insertMany(ctx context.Context, db *mongo.Database, collection string, docs []interface{}) {
	res, err := db.Collection(collection).InsertMany(ctx, docs)
	if err != nil {
		log.Printf("  ERROR inserting into %s.%s: %v", db.Name(), collection, err)
		return
	}
	fmt.Printf("  Inserted %d docs into %s.%s\n", len(res.InsertedIDs), db.Name(), collection)
}

// t is a shorthand for creating time values.
func t(year, month, day int) time.Time {
	return time.Date(year, time.Month(month), day, 10, 0, 0, 0, time.UTC)
}

// tp returns a pointer to a time.
func tp(year, month, day int) *time.Time {
	v := t(year, month, day)
	return &v
}

// intp returns a pointer to an int.
func intp(v int) *int {
	return &v
}

// floatp returns a pointer to a float64.
func floatp(v float64) *float64 {
	return &v
}

// boolp returns a pointer to a bool.
func boolp(v bool) *bool {
	return &v
}
