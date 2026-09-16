package handlers

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/toca-calendar/internal/models/appointment"
	"github.com/oginoino/toca/toca-calendar/internal/services"
)

type visitHandlerRepo struct {
	appointment.Repository
	items    map[string]*appointment.Appointment
	conflict bool
}

func (r *visitHandlerRepo) Create(_ context.Context, a *appointment.Appointment) error {
	copy := *a
	r.items[a.ID] = &copy
	return nil
}
func (r *visitHandlerRepo) GetByID(_ context.Context, id string) (*appointment.Appointment, error) {
	if a := r.items[id]; a != nil {
		copy := *a
		return &copy, nil
	}
	return nil, nil
}
func (r *visitHandlerRepo) Update(_ context.Context, a *appointment.Appointment) error {
	copy := *a
	r.items[a.ID] = &copy
	return nil
}
func (r *visitHandlerRepo) FindConflicts(_ context.Context, _, _, _, _, _, _ string) ([]*appointment.Appointment, error) {
	if r.conflict {
		return []*appointment.Appointment{{ID: "other"}}, nil
	}
	return nil, nil
}

func TestInternalVisitEndpointsPreserveStatusDurationAndIdentity(t *testing.T) {
	gin.SetMode(gin.TestMode)
	repo := &visitHandlerRepo{items: map[string]*appointment.Appointment{}}
	handler := NewAppointmentHandler(services.NewAppointmentService(repo, nil))
	router := gin.New()
	router.POST("/appointments", handler.InternalCreate)
	router.GET("/appointments/:id", handler.InternalGetByID)
	router.PUT("/appointments/:id", handler.InternalUpdate)
	request := func(method, path, body string, expected int) *httptest.ResponseRecorder {
		t.Helper()
		result := httptest.NewRecorder()
		if method == http.MethodPut && strings.HasPrefix(body, "{") {
			body = strings.Replace(body, "{", `{"tenant_id":"agency",`, 1)
		}
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		router.ServeHTTP(result, req)
		if result.Code != expected {
			t.Fatalf("%s %s: got %d want %d: %s", method, path, result.Code, expected, result.Body.String())
		}
		return result
	}
	id := "11111111-1111-4111-8111-111111111111"
	body := `{"id":"` + id + `","tenant_id":"agency","title":"Visita","date":"2099-10-20","time":"14:00","end_time":"15:30","type":"Visita","client":"Lucas","agent":"Corretor","agent_id":"broker","lead_id":"lead","customer_account_id":"client","property_id":"property","status":"Pendente","description":"Garagem"}`
	request(http.MethodPost, "/appointments", body, http.StatusCreated)
	if repo.items[id].Status != appointment.StatusPendente || repo.items[id].EndTime != "15:30" || repo.items[id].CustomerAccountID != "client" {
		t.Fatal("portal details/status were ignored on creation")
	}
	request(http.MethodPost, "/appointments", body, http.StatusCreated)
	if len(repo.items) != 1 {
		t.Fatal("replayed request duplicated the appointment")
	}
	request(http.MethodPut, "/appointments/"+id, `{"status":"Confirmado"}`, http.StatusOK)
	request(http.MethodPut, "/appointments/"+id, `{"date":"2099-10-21","time":"16:00","end_time":"17:30","property_id":"new-property","description":""}`, http.StatusOK)
	if repo.items[id].Status != appointment.StatusReagendado || repo.items[id].EndTime != "17:30" || repo.items[id].PropertyID != "new-property" || repo.items[id].Description != "" {
		t.Fatal("rescheduling or clearing note was not applied")
	}
	result := request(http.MethodGet, "/appointments/"+id+"?tenant_id=agency", "", http.StatusOK)
	var response struct {
		Data appointment.Appointment `json:"data"`
	}
	if err := json.Unmarshal(result.Body.Bytes(), &response); err != nil || response.Data.Time != "16:00" {
		t.Fatalf("invalid authoritative visit read: %v", err)
	}
	request(http.MethodGet, "/appointments/"+id+"?tenant_id=other", "", http.StatusForbidden)
	request(http.MethodGet, "/appointments/"+id, "", http.StatusForbidden)
	repo.conflict = true
	request(http.MethodPut, "/appointments/"+id, `{"time":"18:00","end_time":"19:00"}`, http.StatusConflict)
	if repo.items[id].Time != "16:00" {
		t.Fatal("conflicting update changed persisted appointment")
	}
	request(http.MethodPut, "/appointments/"+id, `{"status":"Cancelado"}`, http.StatusOK)
	if repo.items[id].Status != appointment.StatusCancelado {
		t.Fatal("cancellation lost visit history")
	}
}
