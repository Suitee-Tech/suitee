package service

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"
	_ "time/tzdata" // Keep visit validation working in minimal containers without zoneinfo.
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/oginoino/toca/pkg/clients"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/domain"
	"github.com/oginoino/toca/toca-crm/internal/domain/lead"
)

type visitCalendar interface {
	CreateAppointment(context.Context, clients.CreateAppointmentRequest) (*clients.Appointment, error)
	UpdateAppointment(context.Context, string, clients.UpdateAppointmentRequest) (*clients.Appointment, error)
	GetAppointment(context.Context, string, string) (*clients.Appointment, error)
}

type VisitDetails struct {
	EndTime string `json:"end_time"`
	Note    string `json:"note"`
}

var ErrVisitNotFound = errors.New("Visita ou oportunidade não encontrada.")
var ErrVisitForbidden = errors.New("Você não tem acesso a esta oportunidade.")
var ErrVisitInvalid = errors.New("Informe uma data e horários válidos para a visita.")
var ErrVisitClosed = errors.New("Esta visita foi encerrada. Solicite uma nova visita.")

func (s *LeadService) visitLead(ctx context.Context, id string, client bool) (*lead.Lead, error) {
	l, err := s.repo.GetByID(ctx, id)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrVisitNotFound
		}
		return nil, err
	}
	if l == nil {
		return nil, ErrVisitNotFound
	}
	if client {
		accountID, _ := pkgcontext.GetAccountID(ctx)
		email, _ := pkgcontext.GetEmail(ctx)
		if accountID == "" || (l.AccountID != accountID && (strings.TrimSpace(email) == "" || !strings.EqualFold(strings.TrimSpace(l.Email), strings.TrimSpace(email)))) {
			return nil, ErrVisitForbidden
		}
	} else {
		tenantID, _ := pkgcontext.GetTenantID(ctx)
		if tenantID == "" || l.TenantID != tenantID {
			return nil, ErrVisitForbidden
		}
	}
	// Do not mutate a repository-owned object before an upstream call succeeds.
	copy := *l
	if l.VisitRequest != nil {
		visit := *l.VisitRequest
		copy.VisitRequest = &visit
	}
	return &copy, nil
}

func visitDetails(date, start string, extras []VisitDetails) (VisitDetails, error) {
	details := VisitDetails{}
	if len(extras) > 0 {
		details = extras[0]
	}
	location, err := time.LoadLocation("America/Sao_Paulo")
	if err != nil {
		return details, err
	}
	begins, err := time.ParseInLocation("2006-01-02 15:04", date+" "+start, location)
	if err != nil || !begins.After(time.Now()) {
		return details, ErrVisitInvalid
	}
	if details.EndTime == "" {
		details.EndTime = begins.Add(time.Hour).Format("15:04")
	}
	ends, err := time.ParseInLocation("2006-01-02 15:04", date+" "+details.EndTime, location)
	if err != nil || !ends.After(begins) || utf8.RuneCountInString(details.Note) > 500 {
		return details, ErrVisitInvalid
	}
	details.Note = strings.TrimSpace(details.Note)
	return details, nil
}

func visitClosed(v *lead.VisitRequest) bool {
	return v != nil && (v.Status == "Cancelado" || v.Status == "Concluido" || v.Status == "Concluído")
}

// refreshVisitFromAgenda makes the agenda authoritative for confirmation,
// rescheduling, completion and cancellation, including missed realtime events.
func (s *LeadService) refreshVisitFromAgenda(ctx context.Context, l *lead.Lead) error {
	if l.VisitRequest == nil || l.VisitRequest.AppointmentID == "" {
		return nil
	}
	if s.calendarClient == nil {
		return clients.ErrCalendarUnavailable
	}
	appt, err := s.calendarClient.GetAppointment(ctx, l.VisitRequest.AppointmentID, l.TenantID)
	if errors.Is(err, clients.ErrCalendarNotFound) {
		v := *l.VisitRequest
		v.Status = "Cancelado"
		l.VisitRequest = &v
		return nil
	}
	if err != nil {
		return fmt.Errorf("%w: %v", clients.ErrCalendarUnavailable, err)
	}
	if appt == nil || appt.ID != l.VisitRequest.AppointmentID || appt.TenantID != l.TenantID || appt.LeadID != l.ID {
		return clients.ErrCalendarUnavailable
	}
	v := *l.VisitRequest
	v.Date, v.Time, v.EndTime = appt.Date, appt.Time, appt.EndTime
	v.PropertyID = appt.PropertyID
	v.Status = appt.Status
	if v.Status == "Pendente" || v.Status == "Agendado" {
		v.Status = "Aguardando"
	}
	l.VisitRequest = &v
	return nil
}

func (s *LeadService) buildCalendarVisit(ctx context.Context, l *lead.Lead, propertyID, date, start string, details VisitDetails) (clients.CreateAppointmentRequest, error) {
	tenantID, err := domain.NewTenantID(l.TenantID)
	if err != nil {
		return clients.CreateAppointmentRequest{}, err
	}
	propertyLabel := ""
	if snapshot := l.RecommendedPropertySnapshot; snapshot != nil && snapshot.ID == propertyID {
		propertyLabel = snapshot.Title
	}
	agentName := "Corretor responsável"
	if s.brokerRepo != nil && l.AssignedBrokerID != "" {
		if broker, err := s.brokerRepo.GetByID(ctx, l.AssignedBrokerID); err == nil && broker != nil {
			agentName = broker.Name
		}
	}
	return clients.CreateAppointmentRequest{
		TenantID: tenantID, Title: "Visita solicitada · " + l.Name,
		Date: date, Time: start, EndTime: details.EndTime, Type: "Visita", Priority: "Media",
		Client: l.Name, LeadID: l.ID, PropertyID: propertyID, Property: propertyLabel,
		CustomerAccountID: l.AccountID, Agent: agentName, AgentID: l.AssignedBrokerID,
		Status: "Pendente", Description: details.Note,
	}, nil
}

func (s *LeadService) RequestLeadVisit(ctx context.Context, leadID, propertyID, date, start string, extras ...VisitDetails) error {
	l, err := s.visitLead(ctx, leadID, true)
	if err != nil {
		return err
	}
	details, err := visitDetails(date, start, extras)
	if err != nil {
		return err
	}
	if propertyID == "" {
		propertyID = l.RecommendedPropertyID
	}
	if propertyID == "" {
		return ErrVisitInvalid
	}
	if s.calendarClient == nil {
		return clients.ErrCalendarUnavailable
	}
	if err := s.refreshVisitFromAgenda(ctx, l); err != nil {
		return err
	}
	req, err := s.buildCalendarVisit(ctx, l, propertyID, date, start, details)
	if err != nil {
		return err
	}
	if req.CustomerAccountID == "" {
		req.CustomerAccountID, _ = pkgcontext.GetAccountID(ctx)
	}
	var appt *clients.Appointment
	if l.VisitRequest != nil && l.VisitRequest.AppointmentID != "" && !visitClosed(l.VisitRequest) {
		// Reuse the same commitment for a new requested slot or property.
		if l.VisitRequest.PropertyID == propertyID && l.VisitRequest.Date == date && l.VisitRequest.Time == start && l.VisitRequest.EndTime == details.EndTime && l.VisitRequest.Note == details.Note {
			return nil
		}
		appt, err = s.calendarClient.UpdateAppointment(ctx, l.VisitRequest.AppointmentID, visitUpdate(req))
	} else {
		// A stable UUID recovers a response lost between calendar creation and CRM save.
		previous := ""
		if l.VisitRequest != nil {
			previous = l.VisitRequest.AppointmentID
		}
		req.ID = uuid.NewSHA1(uuid.NameSpaceURL, []byte(l.TenantID+"/"+l.ID+"/"+propertyID+"/"+date+"/"+start+"/"+previous)).String()
		appt, err = s.calendarClient.CreateAppointment(ctx, req)
	}
	if err != nil {
		return visitAgendaError(err)
	}
	if appt == nil || appt.ID == "" {
		return clients.ErrCalendarUnavailable
	}
	l.VisitRequest = &lead.VisitRequest{PropertyID: propertyID, Date: date, Time: start, EndTime: details.EndTime, Note: details.Note, Status: "Aguardando", AppointmentID: appt.ID}
	if err := s.repo.Update(ctx, l); err != nil {
		return err
	}
	s.publishAsync(ctx, ClientVisitRequestedEvent{
		LeadID: l.ID, BrokerID: l.AssignedBrokerID, TenantID: l.TenantID, ClientName: l.Name, ClientEmail: l.Email,
		PropertyID: propertyID, Date: date, Time: start, AppointmentID: appt.ID,
	})
	return nil
}

func visitAgendaError(err error) error {
	if errors.Is(err, clients.ErrCalendarConflict) {
		return err
	}
	return fmt.Errorf("%w: %v", clients.ErrCalendarUnavailable, err)
}

func visitUpdate(req clients.CreateAppointmentRequest) clients.UpdateAppointmentRequest {
	return clients.UpdateAppointmentRequest{TenantID: req.TenantID.String(), Date: req.Date, Time: req.Time, EndTime: req.EndTime, Status: req.Status, PropertyID: req.PropertyID, Property: req.Property, Description: &req.Description, CustomerAccountID: req.CustomerAccountID}
}

func (s *LeadService) UpdateLeadVisit(ctx context.Context, id, date, start string, extras ...VisitDetails) error {
	l, err := s.visitLead(ctx, id, true)
	if err != nil {
		return err
	}
	if err := s.refreshVisitFromAgenda(ctx, l); err != nil {
		return err
	}
	if l.VisitRequest == nil {
		return ErrVisitNotFound
	}
	if visitClosed(l.VisitRequest) {
		return ErrVisitClosed
	}
	if len(extras) == 0 {
		extras = []VisitDetails{{Note: l.VisitRequest.Note}}
	}
	return s.RequestLeadVisit(ctx, id, l.VisitRequest.PropertyID, date, start, extras...)
}

func (s *LeadService) CancelLeadVisit(ctx context.Context, id string) error {
	l, err := s.visitLead(ctx, id, true)
	if err != nil {
		return err
	}
	if err := s.refreshVisitFromAgenda(ctx, l); err != nil {
		return err
	}
	if l.VisitRequest == nil {
		return ErrVisitNotFound
	}
	if l.VisitRequest.Status == "Cancelado" {
		return nil
	}
	if visitClosed(l.VisitRequest) {
		return ErrVisitClosed
	}
	if l.VisitRequest.AppointmentID != "" {
		if _, err := s.calendarClient.UpdateAppointment(ctx, l.VisitRequest.AppointmentID, clients.UpdateAppointmentRequest{TenantID: l.TenantID, Status: "Cancelado"}); err != nil {
			return visitAgendaError(err)
		}
	}
	l.VisitRequest.Status = "Cancelado"
	return s.repo.Update(ctx, l)
}

func (s *LeadService) ConfirmLeadVisit(ctx context.Context, id string) error {
	l, err := s.visitLead(ctx, id, false)
	if err != nil {
		return err
	}
	if err := s.refreshVisitFromAgenda(ctx, l); err != nil {
		return err
	}
	if l.VisitRequest == nil {
		return ErrVisitNotFound
	}
	if visitClosed(l.VisitRequest) {
		return ErrVisitClosed
	}
	if l.VisitRequest.AppointmentID == "" {
		return clients.ErrCalendarUnavailable
	}
	if _, err := s.calendarClient.UpdateAppointment(ctx, l.VisitRequest.AppointmentID, clients.UpdateAppointmentRequest{TenantID: l.TenantID, Status: "Confirmado"}); err != nil {
		return visitAgendaError(err)
	}
	l.VisitRequest.Status = "Confirmado"
	if err := s.repo.Update(ctx, l); err != nil {
		return err
	}
	s.publishAsync(ctx, ClientVisitConfirmedEvent{LeadID: l.ID, BrokerID: l.AssignedBrokerID, TenantID: l.TenantID, ClientEmail: l.Email, Date: l.VisitRequest.Date, Time: l.VisitRequest.Time})
	return nil
}
