package database

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
)

type migrationIndexKey struct {
	Key   string `json:"key"`
	Value int    `json:"value"`
}

type migrationIndex struct {
	Collection string              `json:"collection"`
	Keys       []migrationIndexKey `json:"keys"`
	Unique     bool                `json:"unique,omitempty"`
}

type migrationFile struct {
	Indexes []migrationIndex `json:"indexes"`
}

type migrationEntry struct {
	Version   int       `bson:"version"`
	Name      string    `bson:"name"`
	AppliedAt time.Time `bson:"applied_at"`
}

var migrationFileRe = regexp.MustCompile(`^(\d+)_.*\.up\.json$`)

func RunMigrations(db *mongo.Database, dir string) error {
	if dir == "" {
		return fmt.Errorf("migrations dir is required")
	}
	if db == nil {
		return fmt.Errorf("database is nil")
	}

	entries, err := os.ReadDir(dir)
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return err
	}

	type f struct {
		version int
		name    string
		path    string
	}
	files := make([]f, 0, len(entries))
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		m := migrationFileRe.FindStringSubmatch(e.Name())
		if len(m) != 2 {
			continue
		}
		v, err := strconv.Atoi(m[1])
		if err != nil {
			return fmt.Errorf("invalid migration version: %s", e.Name())
		}
		files = append(files, f{
			version: v,
			name:    e.Name(),
			path:    filepath.Join(dir, e.Name()),
		})
	}

	sort.Slice(files, func(i, j int) bool {
		return files[i].version < files[j].version
	})

	coll := db.Collection("schema_migrations")
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	for _, mf := range files {
		var existing migrationEntry
		err := coll.FindOne(ctx, bson.M{"version": mf.version}).Decode(&existing)
		if err == nil {
			log.Printf("Migration %d already applied (%s)", mf.version, existing.Name)
			continue
		}
		if err != mongo.ErrNoDocuments {
			return err
		}

		raw, err := os.ReadFile(mf.path)
		if err != nil {
			return err
		}

		var payload migrationFile
		if err := json.Unmarshal(raw, &payload); err != nil {
			return fmt.Errorf("invalid migration file %s: %w", mf.name, err)
		}

		defs := make([]IndexDef, 0, len(payload.Indexes))
		for _, idx := range payload.Indexes {
			keys := make(bson.D, 0, len(idx.Keys))
			for _, k := range idx.Keys {
				keys = append(keys, bson.E{Key: k.Key, Value: k.Value})
			}
			defs = append(defs, IndexDef{
				Collection: idx.Collection,
				Keys:       keys,
				Unique:     idx.Unique,
			})
		}

		if err := EnsureIndexes(db, defs); err != nil {
			return fmt.Errorf("migration %d failed: %w", mf.version, err)
		}

		_, err = coll.InsertOne(ctx, migrationEntry{
			Version:   mf.version,
			Name:      mf.name,
			AppliedAt: time.Now(),
		})
		if err != nil {
			return err
		}

		log.Printf("Migration %d applied (%s)", mf.version, mf.name)
	}

	return nil
}

