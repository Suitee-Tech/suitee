package main

import (
"context"
"fmt"
"log"
"go.mongodb.org/mongo-driver/v2/bson"
"go.mongodb.org/mongo-driver/v2/mongo"
"go.mongodb.org/mongo-driver/v2/mongo/options"
)

func main() {
client, err := mongo.Connect(options.Client().ApplyURI("mongodb://localhost:27017"))
if err != nil {
log.Fatal(err)
}
defer client.Disconnect(context.Background())

coll := client.Database("toca_core").Collection("properties")

var result bson.M
err = coll.FindOne(context.Background(), bson.M{}).Decode(&result)
if err != nil {
log.Fatal(err)
}

fmt.Printf("Property ID: %v\n", result["_id"])
if media, ok := result["media"].(bson.M); ok {
fmt.Printf("Media: %+v\n", media)
if images, ok := media["images"].(bson.A); ok {
fmt.Printf("Images length: %d\n", len(images))
if len(images) > 0 {
fmt.Printf("First image: %+v\n", images[0])
}
} else {
fmt.Printf("Images not found or type mismatch: %T\n", media["images"])
}
} else {
fmt.Printf("Media not found or type mismatch: %T\n", result["media"])
}
}
