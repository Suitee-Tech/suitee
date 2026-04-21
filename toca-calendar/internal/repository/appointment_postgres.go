package repository

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/oginoino/toca/pkg/database"
	"github.com/oginoino/toca/toca-calendar/internal/domain/appointment"
)

type appointmentPostgresRepository struct {
	db *database.PostgresDB
}

func NewAppointmentPostgresRepository(db *database.PostgresDB) appointment.Repository {
	return &appointmentPostgresRepository{db: db}
}

func (r *appointmentPostgresRepository) Create(ctx context.Context, appt *appointment.Appointment) error {
	if appt.ID == "" {
		appt.ID = uuid.NewString()
	}
	appt.CreatedAt = time.Now()
	metadata, _ := json.Marshal(appt)
	query := `INSERT INTO calendar.appointments (id, tenant_id, metadata) VALUES ($1, $2, $3) RETURNING created_at`
	return r.db.QueryRowContext(ctx, query, appt.ID, appt.TenantID, metadata).Scan(&appt.CreatedAt)
}

func (r *appointmentPostgresRepository) GetByID(ctx context.Context, id string) (*appointment.Appointment, error) {
	var metadata []byte
	err := r.db.QueryRowContext(ctx, "SELECT metadata FROM calendar.appointments WHERE id = $1", id).Scan(&metadata)
	if err != nil {
		return nil, fmt.Errorf("appointment not found: %w", err)
	}
	var a appointment.Appointment
	json.Unmarshal(metadata, &a)
	return &a, nil
}

func (r *appointmentPostgresRepository) Update(ctx context.Context, appt *appointment.Appointment) error {
	appt.UpdatedAt = time.Now()
	metadata, _ := json.Marshal(appt)
	_, err := r.db.ExecContext(ctx, "UPDATE calendar.appointments SET metadata = $1 WHERE id = $2 AND tenant_id = $3", metadata, appt.ID, appt.TenantID)
	return err
}

func (r *appointmentPostgresRepository) Delete(ctx context.Context, id string) error {
	_, err := r.db.ExecContext(ctx, "DELETE FROM calendar.appointments WHERE id = $1", id)
	return err
}

func (r *appointmentPostgresRepository) List(ctx context.Context, tenantID string, filters appointment.ListFilters) ([]*appointment.Appointment, int64, error) {
	return nil, 0, fmt.Errorf("not implemented in postgres pilot")
}

func (r *appointmentPostgresRepository) FindConflicts(ctx context.Context, tenantID, agentID, date, startTime, endTime, excludeID string) ([]*appointment.Appointment, error) {
	return nil, fmt.Errorf("not implemented in postgres pilot")
}
