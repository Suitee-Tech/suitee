package services

import (
	"context"
	"testing"
	"time"

	"github.com/oginoino/toca/toca-calendar/internal/models/appointment"
	"github.com/stretchr/testify/require"
)

func TestWave4CalendarLinkBindsAppointmentAndBlocksPrivate(t *testing.T) {
	link := NewCalendarLink("calendar-secret-only", "https://api.example")
	expires := time.Now().Add(time.Hour)
	url := link.URL("appt-A", "tenant-1", expires)
	tok := tokenOf(t, url)

	// Token minted for appt-A must not validate for appt-B even in same tenant.
	_, ok := link.VerifyForAppointment("appt-B", tok, time.Now())
	require.False(t, ok, "token for appt-A must not authorize appt-B")

	tenantID, ok := link.VerifyForAppointment("appt-A", tok, time.Now())
	require.True(t, ok)
	require.Equal(t, "tenant-1", tenantID)

	// Private appointments must never produce a public link or download.
	priv := &appointment.Appointment{
		ID:         "appt-priv",
		TenantID:   "tenant-1",
		Title:      "Compromisso Pessoal",
		Date:       "2099-10-10",
		Time:       "14:00",
		EndTime:    "15:00",
		Status:     appointment.StatusConfirmado,
		Type:       appointment.TypeVisita,
		Visibility: appointment.VisibilityPrivate,
	}
	svc := NewAppointmentService(calendarRepoStub{appt: priv}, nil).WithCalendarLinks(link)
	require.Empty(t, svc.CalendarURL(context.Background(), priv), "private appointment must not expose public calendar URL")

	privURL := link.URL("appt-priv", "tenant-1", expires)
	_, _, err := svc.PublicCalendarFile(context.Background(), "appt-priv", tokenOf(t, privURL))
	require.ErrorIs(t, err, ErrNotFound)
}
