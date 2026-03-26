package mongodb

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/fiscal"
	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

type FiscalRepository struct {
	nfse      *mongo.Collection
	dimob     *mongo.Collection
	informes  *mongo.Collection
	deadlines *mongo.Collection
	reports   *mongo.Collection
	charges   *mongo.Collection
	transfers *mongo.Collection
}

func NewFiscalRepository(db *mongo.Database) *FiscalRepository {
	return &FiscalRepository{
		nfse:      db.Collection("fiscal_nfse"),
		dimob:     db.Collection("fiscal_dimob"),
		informes:  db.Collection("fiscal_informes"),
		deadlines: db.Collection("fiscal_deadlines"),
		reports:   db.Collection("fiscal_reports"),
		charges:   db.Collection("charges"),
		transfers: db.Collection("transfers"),
	}
}

// ── Calendar / Deadlines ──

func (r *FiscalRepository) GetCalendar(ctx context.Context, tenantID string, year int) ([]*fiscal.FiscalDeadline, error) {
	filter := bson.M{"tenant_id": tenantID}
	if year > 0 {
		startOfYear := time.Date(year, 1, 1, 0, 0, 0, 0, time.UTC)
		endOfYear := time.Date(year+1, 1, 1, 0, 0, 0, 0, time.UTC)
		filter["due_date"] = bson.M{"$gte": startOfYear, "$lt": endOfYear}
	}

	cursor, err := r.deadlines.Find(ctx, filter, options.Find().SetSort(bson.M{"due_date": 1}))
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	var deadlines []*fiscal.FiscalDeadline
	if err := cursor.All(ctx, &deadlines); err != nil {
		return nil, err
	}
	if deadlines == nil {
		deadlines = make([]*fiscal.FiscalDeadline, 0)
	}
	return deadlines, nil
}

// ── DIMOB ──

func (r *FiscalRepository) GetDimobByYear(ctx context.Context, tenantID string, year int) (*fiscal.DimobReport, error) {
	var report fiscal.DimobReport
	filter := bson.M{"tenant_id": tenantID, "year": year}
	err := r.dimob.FindOne(ctx, filter).Decode(&report)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, err
	}
	return &report, nil
}

func (r *FiscalRepository) SaveDimob(ctx context.Context, report *fiscal.DimobReport) error {
	_, err := r.dimob.InsertOne(ctx, report)
	return err
}

func (r *FiscalRepository) UpdateDimob(ctx context.Context, report *fiscal.DimobReport) error {
	filter := bson.M{"_id": report.ID}
	_, err := r.dimob.ReplaceOne(ctx, filter, report)
	return err
}

// ── NFS-e ──

func (r *FiscalRepository) ListNfse(ctx context.Context, tenantID, month, status string, limit, offset int64) ([]*fiscal.Nfse, int64, error) {
	filter := bson.M{"tenant_id": tenantID}
	if month != "" {
		filter["reference_month"] = month
	}
	if status != "" {
		filter["status"] = status
	}

	total, err := r.nfse.CountDocuments(ctx, filter)
	if err != nil {
		return nil, 0, err
	}

	opts := options.Find().
		SetSort(bson.M{"created_at": -1}).
		SetSkip(offset).
		SetLimit(limit)

	cursor, err := r.nfse.Find(ctx, filter, opts)
	if err != nil {
		return nil, 0, err
	}
	defer cursor.Close(ctx)

	var nfses []*fiscal.Nfse
	if err := cursor.All(ctx, &nfses); err != nil {
		return nil, 0, err
	}
	if nfses == nil {
		nfses = make([]*fiscal.Nfse, 0)
	}
	return nfses, total, nil
}

func (r *FiscalRepository) SaveNfse(ctx context.Context, nfse *fiscal.Nfse) error {
	_, err := r.nfse.InsertOne(ctx, nfse)
	return err
}

// ── Informes ──

func (r *FiscalRepository) ListInformes(ctx context.Context, tenantID string, year int) ([]*fiscal.Informe, error) {
	filter := bson.M{"tenant_id": tenantID}
	if year > 0 {
		filter["year"] = year
	}

	cursor, err := r.informes.Find(ctx, filter, options.Find().SetSort(bson.M{"created_at": -1}))
	if err != nil {
		return nil, err
	}
	defer cursor.Close(ctx)

	var informes []*fiscal.Informe
	if err := cursor.All(ctx, &informes); err != nil {
		return nil, err
	}
	if informes == nil {
		informes = make([]*fiscal.Informe, 0)
	}
	return informes, nil
}

func (r *FiscalRepository) SaveInforme(ctx context.Context, informe *fiscal.Informe) error {
	_, err := r.informes.InsertOne(ctx, informe)
	return err
}

// ── Report History ──

func (r *FiscalRepository) ListReports(ctx context.Context, tenantID string, limit, offset int64) ([]*fiscal.ReportHistory, int64, error) {
	filter := bson.M{"tenant_id": tenantID}

	total, err := r.reports.CountDocuments(ctx, filter)
	if err != nil {
		return nil, 0, err
	}

	opts := options.Find().
		SetSort(bson.M{"generated_at": -1}).
		SetSkip(offset).
		SetLimit(limit)

	cursor, err := r.reports.Find(ctx, filter, opts)
	if err != nil {
		return nil, 0, err
	}
	defer cursor.Close(ctx)

	var reports []*fiscal.ReportHistory
	if err := cursor.All(ctx, &reports); err != nil {
		return nil, 0, err
	}
	if reports == nil {
		reports = make([]*fiscal.ReportHistory, 0)
	}
	return reports, total, nil
}

func (r *FiscalRepository) GetReportByID(ctx context.Context, id string) (*fiscal.ReportHistory, error) {
	var report fiscal.ReportHistory
	filter := bson.M{"_id": id}
	err := r.reports.FindOne(ctx, filter).Decode(&report)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, fmt.Errorf("report not found")
		}
		return nil, err
	}
	return &report, nil
}

func (r *FiscalRepository) SaveReport(ctx context.Context, report *fiscal.ReportHistory) error {
	_, err := r.reports.InsertOne(ctx, report)
	return err
}

// ── Aggregations for DIMOB generation ──

func (r *FiscalRepository) CountChargesByYear(ctx context.Context, tenantID string, year int, chargeType string) (int, float64, error) {
	startOfYear := time.Date(year, 1, 1, 0, 0, 0, 0, time.UTC)
	endOfYear := time.Date(year+1, 1, 1, 0, 0, 0, 0, time.UTC)

	filter := bson.M{
		"tenant_id":  tenantID,
		"status":     "PAID",
		"created_at": bson.M{"$gte": startOfYear, "$lt": endOfYear},
	}
	if chargeType != "" {
		filter["type"] = chargeType
	}

	count, err := r.charges.CountDocuments(ctx, filter)
	if err != nil {
		return 0, 0, err
	}

	// Aggregate total amount
	pipeline := bson.A{
		bson.M{"$match": filter},
		bson.M{"$group": bson.M{"_id": nil, "total": bson.M{"$sum": "$total_amount"}}},
	}

	cursor, err := r.charges.Aggregate(ctx, pipeline)
	if err != nil {
		return int(count), 0, nil
	}
	defer cursor.Close(ctx)

	var results []struct {
		Total float64 `bson:"total"`
	}
	if err := cursor.All(ctx, &results); err != nil || len(results) == 0 {
		return int(count), 0, nil
	}

	return int(count), results[0].Total, nil
}
