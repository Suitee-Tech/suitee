package main

import (
"fmt"
"go.mongodb.org/mongo-driver/v2/bson"
)

type propertyDoc struct {
Media struct {
Images []struct {
URL   string `bson:"url"`
Order int    `bson:"order"`
} `bson:"images,omitempty"`
} `bson:"media,omitempty"`
}

func mainPropertyDoc() {
doc := bson.M{
"media": bson.M{
"images": []bson.M{
{"url": "https://placeholder.co/800x600", "order": 1},
},
},
}
b, _ := bson.Marshal(doc)
var p propertyDoc
bson.Unmarshal(b, &p)
fmt.Printf("%+v\n", p)
}
