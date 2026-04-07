package main

import (
	"encoding/json"
	"fmt"
)

type UpdateRouletteConfigDTO struct {
	Enabled       *bool     `json:"enabled"`
	ActiveBrokers []string `json:"active_brokers"`
}

func main() {
	var req UpdateRouletteConfigDTO
	err := json.Unmarshal([]byte(`{"active_brokers": []}`), &req)
	if err != nil {
		panic(err)
	}
	if req.ActiveBrokers == nil {
		fmt.Println("IS NIL")
	} else {
		fmt.Printf("NOT NIL, len=%d\n", len(req.ActiveBrokers))
	}

	var req2 UpdateRouletteConfigDTO
	err = json.Unmarshal([]byte(`{"enabled": false}`), &req2)
	if err != nil {
		panic(err)
	}
	if req2.ActiveBrokers == nil {
		fmt.Println("IS NIL")
	} else {
		fmt.Printf("NOT NIL, len=%d\n", len(req2.ActiveBrokers))
	}
}
