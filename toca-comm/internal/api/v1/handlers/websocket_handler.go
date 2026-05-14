package handlers

import (
	"log"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/gorilla/websocket"
	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-comm/internal/service"
)

var upgrader = websocket.Upgrader{
	ReadBufferSize:  1024,
	WriteBufferSize: 1024,
	CheckOrigin: func(r *http.Request) bool {
		// In production, you should check the origin
		return true
	},
}

type WebSocketHandler struct {
	hub *service.Hub
}

func NewWebSocketHandler(hub *service.Hub) *WebSocketHandler {
	return &WebSocketHandler{
		hub: hub,
	}
}

// ServeWS handles websocket requests from the peer.
func (h *WebSocketHandler) ServeWS(c *gin.Context) {
	tenantID, err := pkgcontext.GetTenantID(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Tenant ID is required"})
		return
	}

	userID, err := pkgcontext.GetAccountID(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Account ID is required"})
		return
	}

	role, _ := pkgcontext.GetFunctionalRole(c.Request.Context())

	// O middleware injeta tenant_id no contexto mesmo quando vazio (quando o JWT não tem tenant_id).
	// Para manter consistência entre serviços, fazemos fallback para account_id.
	if tenantID == "" {
		tenantID = userID
	}

	// If the auth middleware accepted a Sec-WebSocket-Protocol token
	// ("Bearer.<jwt>"), gorilla/websocket requires us to echo that
	// subprotocol in the upgrade response — otherwise the client aborts.
	var upgradeHeaders http.Header
	if proto, ok := c.Get("ws_subprotocol"); ok {
		if s, ok := proto.(string); ok && s != "" {
			upgradeHeaders = http.Header{"Sec-WebSocket-Protocol": []string{s}}
		}
	}
	conn, err := upgrader.Upgrade(c.Writer, c.Request, upgradeHeaders)
	if err != nil {
		log.Println("upgrade error:", err)
		return
	}

	client := &service.Client{
		Hub:      h.hub,
		Conn:     conn,
		Send:     make(chan []byte, 256),
		TenantID: tenantID,
		UserID:   userID,
		Role:     role,
	}

	client.Hub.Register <- client

	// Allow collection of memory referenced by the caller by doing all work in
	// new goroutines.
	go client.WritePump()
	go client.ReadPump()
}
