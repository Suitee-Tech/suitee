package handlers_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestInternalOps_RejectsClienteRoleJWTWith403(t *testing.T) {
	jwks := newTestJWKS(t)
	defer jwks.server.Close()

	insp, tkt, maint := newOpsFakes()
	r := opsRouter(t, jwks.server.URL, insp, tkt, maint)
	token := jwks.token(t, "tenant-a", "cliente")

	w := doInternalRequest(t, r, http.MethodGet, "/api/v1/ops/internal/inspections?contract_id=c1", "",
		map[string]string{"Authorization": "Bearer " + token})

	assert.Equal(t, http.StatusForbidden, w.Code, "cliente não pode acessar /ops/internal: %s", w.Body.String())
	assert.Empty(t, insp.seen(), "repositório não pode ser consultado por JWT com role cliente")
}
