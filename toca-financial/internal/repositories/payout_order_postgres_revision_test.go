package repositories

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/oginoino/toca/toca-financial/internal/domain/payout_order"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestDecodeVersionedPayoutOrderUsesPhysicalRevision(t *testing.T) {
	metadataRevision := time.Date(2026, 8, 10, 12, 0, 0, 0, time.UTC)
	physicalRevision := metadataRevision.Add(5 * time.Minute)
	encoded, err := json.Marshal(&payout_order.PayoutOrder{ID: "payout-revision", UpdatedAt: metadataRevision})
	require.NoError(t, err)

	decoded, err := decodeVersionedPayoutOrder(encoded, physicalRevision)

	require.NoError(t, err)
	assert.Equal(t, physicalRevision, decoded.UpdatedAt)
	assert.NotEqual(t, metadataRevision, decoded.UpdatedAt)
}

func TestSourceEventLookupSelectsLatestActivePayout(t *testing.T) {
	query := strings.ToUpper(getActivePayoutOrderBySourceEventQuery)
	assert.Contains(t, query, "<> 'CANCELLED'")
	assert.Contains(t, query, "ORDER BY CREATED_AT DESC")
	assert.Contains(t, query, "LIMIT 1")
}

func TestBuildPayoutOrderWhereMatchesSourceRefDealID(t *testing.T) {
	where, args := buildPayoutOrderWhere("tenant-1", payout_order.ListFilter{
		DealID:        "deal-123",
		RecipientType: "broker",
	})
	assert.Contains(t, where, "(metadata->>'deal_id') = $2 OR (metadata->'source_ref'->>'deal_id') = $2")
	assert.Contains(t, where, "(metadata->>'recipient_type') = $3")
	assert.Equal(t, []any{"tenant-1", "deal-123", "broker"}, args)
}
