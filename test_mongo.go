package main

import (
	"context"
	"fmt"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type CompanyMember struct {
	AccountID string `bson:"account_id"`
	Profile   string `bson:"profile"`
}

type Company struct {
	ID      string          `bson:"_id,omitempty"`
	Members []CompanyMember `bson:"members"`
}

type Account struct {
	ID      string   `bson:"_id,omitempty"`
	Company *Company `bson:"company,omitempty"`
}

func main() {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	client, err := mongo.Connect(options.Client().ApplyURI("mongodb://localhost:27017"))
	if err != nil {
		panic(err)
	}
	defer client.Disconnect(ctx)

	coll := client.Database("testdb").Collection("accounts")
	coll.Drop(ctx)

	acc := Account{
		ID: "acc1",
		Company: &Company{
			ID: "comp1",
			Members: []CompanyMember{
				{AccountID: "user1", Profile: "admin"},
				{AccountID: "user2", Profile: "member"},
			},
		},
	}
	_, err = coll.InsertOne(ctx, acc)
	if err != nil {
		panic(err)
	}

	// Now remove user2
	var newMembers []CompanyMember
	for _, m := range acc.Company.Members {
		if m.AccountID != "user2" {
			newMembers = append(newMembers, m)
		}
	}
	acc.Company.Members = newMembers

	update := bson.M{"$set": acc}
	_, err = coll.UpdateOne(ctx, bson.M{"_id": "acc1"}, update)
	if err != nil {
		panic(err)
	}

	var updatedAcc Account
	err = coll.FindOne(ctx, bson.M{"_id": "acc1"}).Decode(&updatedAcc)
	if err != nil {
		panic(err)
	}

	fmt.Printf("Members count: %d\n", len(updatedAcc.Company.Members))
	for _, m := range updatedAcc.Company.Members {
		fmt.Printf("Member: %s\n", m.AccountID)
	}
}
