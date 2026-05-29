package clients

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"time"

	"github.com/oginoino/toca/pkg/domain"
)

type Appointment struct {
	ID          string    `json:"id"`
	Title       string    `json:"title"`
	Date        string    `json:"date"`
	Time        string    `json:"time"`
	EndTime     string    `json:"end_time"`
	Type        string    `json:"type"`
	Status      string    `json:"status"`
	Description string    `json:"description,omitempty"`
	Property    string    `json:"property,omitempty"`
	CreatedAt   time.Time `json:"created_at"`
}

type CalendarClient struct {
	BaseClient *BaseClient
}

func NewCalendarClient() *CalendarClient {
	return &CalendarClient{
		BaseClient: NewBaseClient(os.Getenv("CALENDAR_SERVICE_URL")),
	}
}

// CreateAppointmentRequest is the payload to create an appointment.
//
// TenantID is the typed tenant identifier — see pkg/domain.TenantID for
// the rationale. CustomerAccountID is a *different* concept (the
// customer's portal account) and intentionally remains a string until
// pkg/domain.AccountID lands; mixing the two at a call site was one of
// the reasons we typed TenantID in the first place.
type CreateAppointmentRequest struct {
	TenantID          domain.TenantID `json:"tenant_id"`
	Title             string          `json:"title"`
	Date              string          `json:"date"`
	Time              string          `json:"time"`
	EndTime           string          `json:"end_time"`
	Type              string          `json:"type"`
	Priority          string          `json:"priority"`
	Client            string          `json:"client"`
	LeadID            string          `json:"lead_id,omitempty"`
	Property          string          `json:"property,omitempty"`
	CustomerAccountID string          `json:"customer_account_id,omitempty"`
	DealID            string          `json:"deal_id"`
	PropertyID        string          `json:"property_id"`
	Agent             string          `json:"agent"`
	AgentID           string          `json:"agent_id,omitempty"`
	Status            string          `json:"status"`
	Description       string          `json:"description"`
}

// CreateAppointment creates an appointment in calendar service
func (c *CalendarClient) CreateAppointment(ctx context.Context, req CreateAppointmentRequest) (*Appointment, error) {
	path := "/api/v1/calendar/internal/appointments"
	resp, err := c.BaseClient.Do(ctx, http.MethodPost, path, req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusCreated && resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("calendar service returned status: %d", resp.StatusCode)
	}

	var response struct {
		Data *Appointment `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&response); err != nil {
		return nil, err
	}

	return response.Data, nil
}

// ListAppointmentsByDeal lists appointments by deal id
func (c *CalendarClient) ListAppointmentsByDeal(ctx context.Context, dealID string) ([]*Appointment, error) {
	path := fmt.Sprintf("/api/v1/calendar/internal/deals/%s/appointments", dealID)
	resp, err := c.BaseClient.Do(ctx, http.MethodGet, path, nil)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("calendar service returned status: %d", resp.StatusCode)
	}

	var response struct {
		Data []*Appointment `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&response); err != nil {
		return nil, err
	}

	return response.Data, nil
}
