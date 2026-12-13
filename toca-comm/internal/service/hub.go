package service

import (
	"bytes"
	"encoding/json"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
	"github.com/oginoino/toca/toca-comm/internal/domain/message"
)

// Client represents an active WebSocket connection
type Client struct {
	Hub       *Hub
	Conn      *websocket.Conn
	Send      chan []byte
	TenantID  string
	UserID    string
	Role      string
	closeOnce sync.Once
}

func (c *Client) closeSend() {
	if c == nil || c.Send == nil {
		return
	}
	c.closeOnce.Do(func() {
		close(c.Send)
	})
}

// Hub maintains the set of active clients and broadcasts messages
type Hub struct {
	// Registered clients mapped by TenantID and UserID
	// map[tenantID]map[userID]map[*Client]bool
	clients map[string]map[string]map[*Client]bool

	// Register requests from the clients
	Register chan *Client

	// Unregister requests from clients
	Unregister chan *Client

	// Webhook endpoint optionally configured via COMM_PUSH_WEBHOOK_URL.
	WebhookURL string

	mu sync.RWMutex
}

func NewHub() *Hub {
	return &Hub{
		clients:    make(map[string]map[string]map[*Client]bool),
		Register:   make(chan *Client),
		Unregister: make(chan *Client),
		WebhookURL: strings.TrimSpace(os.Getenv("COMM_PUSH_WEBHOOK_URL")),
	}
}

func (h *Hub) Run() {
	for {
		select {
		case client := <-h.Register:
			h.mu.Lock()
			if h.clients[client.TenantID] == nil {
				h.clients[client.TenantID] = make(map[string]map[*Client]bool)
			}
			if h.clients[client.TenantID][client.UserID] == nil {
				h.clients[client.TenantID][client.UserID] = make(map[*Client]bool)
			}
			h.clients[client.TenantID][client.UserID][client] = true
			h.mu.Unlock()

		case client := <-h.Unregister:
			h.mu.Lock()
			h.removeClientLocked(client)
			h.mu.Unlock()
		}
	}
}

// removeClientLocked deletes client from the hub map and closes Send at most once.
// Caller must hold h.mu.Lock().
func (h *Hub) removeClientLocked(client *Client) {
	if client == nil {
		return
	}
	userClients := h.clients[client.TenantID][client.UserID]
	if _, ok := userClients[client]; ok {
		delete(userClients, client)
		client.closeSend()
		if len(userClients) == 0 {
			delete(h.clients[client.TenantID], client.UserID)
		}
		if len(h.clients[client.TenantID]) == 0 {
			delete(h.clients, client.TenantID)
		}
	}
}

func (h *Hub) evictClients(clients []*Client) {
	if len(clients) == 0 {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, client := range clients {
		h.removeClientLocked(client)
	}
}

// WSEvent represents an event to be sent over WebSocket
type WSEvent struct {
	Type    string      `json:"type"`
	Payload interface{} `json:"payload"`
}

// triggerWebhook asynchronously calls a webhook to notify offline clients
func (h *Hub) triggerWebhook(tenantID string, userID string, msg *message.Message) {
	if h.WebhookURL == "" {
		return
	}

	go func() {
		payload := map[string]interface{}{
			"tenant_id": tenantID,
			"user_id":   userID,
			"message":   msg,
		}
		data, _ := json.Marshal(payload)

		client := &http.Client{Timeout: 5 * time.Second}
		req, err := http.NewRequest("POST", h.WebhookURL, bytes.NewBuffer(data))
		if err != nil {
			return
		}
		req.Header.Set("Content-Type", "application/json")

		// Ignore response in fire-and-forget
		resp, err := client.Do(req)
		if err == nil {
			resp.Body.Close()
		}
	}()
}

// BroadcastMessage sends a message to specific users within a tenant.
func (h *Hub) BroadcastMessage(tenantID string, userIDs []string, msg *message.Message) {
	data, err := json.Marshal(WSEvent{Type: "new_message", Payload: msg})
	if err != nil {
		return
	}
	h.broadcastToUserIDs(tenantID, userIDs, data)
	for _, userID := range userIDs {
		h.triggerWebhook(tenantID, userID, msg)
	}
}

// BroadcastEvent sends a generic event to specific users within a tenant.
func (h *Hub) BroadcastEvent(tenantID string, userIDs []string, eventType string, payload interface{}) {
	data, err := json.Marshal(WSEvent{Type: eventType, Payload: payload})
	if err != nil {
		return
	}
	h.broadcastToUserIDs(tenantID, userIDs, data)
}

func (h *Hub) broadcastToUserIDs(tenantID string, userIDs []string, data []byte) {
	var stale []*Client

	h.mu.RLock()
	seen := make(map[*Client]bool)
	deliver := func(userClients map[*Client]bool) {
		for client := range userClients {
			if seen[client] {
				continue
			}
			seen[client] = true
			if client.Send == nil {
				continue
			}
			select {
			case client.Send <- data:
			default:
				stale = append(stale, client)
			}
		}
	}

	// 1) Entrega pelo tenant do canal (caminho padrão).
	if tenantClients, ok := h.clients[tenantID]; ok {
		for _, userID := range userIDs {
			if userClients, ok := tenantClients[userID]; ok {
				deliver(userClients)
			}
		}
	}

	// 2) Fallback: entrega por userID em QUALQUER tenant (cliente do portal
	// pode ter tenant do token divergente do canal — sem isso ele não recebe
	// mensagens em tempo real).
	for _, userID := range userIDs {
		for _, tenantClients := range h.clients {
			if userClients, ok := tenantClients[userID]; ok {
				deliver(userClients)
			}
		}
	}
	h.mu.RUnlock()

	h.evictClients(stale)
}

// BroadcastEventToTenant sends a generic event to every connected client of a tenant,
// regardless of user ID. Use this for monitoring/live-feed events that multiple roles
// (admins, managers, the assigned user) need to observe simultaneously.
func (h *Hub) BroadcastEventToTenant(tenantID string, eventType string, payload interface{}) {
	h.broadcastToTenant(tenantID, eventType, payload, false)
}

func (h *Hub) BroadcastEventToTenantInternal(tenantID string, eventType string, payload interface{}) {
	h.broadcastToTenant(tenantID, eventType, payload, true)
}

// BroadcastEventToRoles envia evento apenas para conexões ativas no tenant
// cujo Role corresponda a um dos papéis informados (case-insensitive),
// ignorando usuários já incluídos em excludeUserIDs para evitar duplicatas.
func (h *Hub) BroadcastEventToRoles(tenantID string, roles []string, excludeUserIDs []string, eventType string, payload interface{}) {
	if h == nil || tenantID == "" || len(roles) == 0 {
		return
	}
	allowed := make(map[string]bool, len(roles))
	for _, r := range roles {
		norm := strings.ToLower(strings.TrimSpace(r))
		if norm != "" {
			allowed[norm] = true
		}
	}
	if len(allowed) == 0 {
		return
	}
	excluded := make(map[string]bool, len(excludeUserIDs))
	for _, id := range excludeUserIDs {
		if id != "" {
			excluded[id] = true
		}
	}
	data, err := json.Marshal(WSEvent{Type: eventType, Payload: payload})
	if err != nil {
		return
	}
	var stale []*Client
	h.mu.RLock()
	if tenantClients, ok := h.clients[tenantID]; ok {
		for userID, userClients := range tenantClients {
			if excluded[userID] {
				continue
			}
			for client := range userClients {
				if !allowed[strings.ToLower(strings.TrimSpace(client.Role))] {
					continue
				}
				if client.Send == nil {
					continue
				}
				select {
				case client.Send <- data:
				default:
					stale = append(stale, client)
				}
			}
		}
	}
	h.mu.RUnlock()
	h.evictClients(stale)
}

func (h *Hub) broadcastToTenant(tenantID string, eventType string, payload interface{}, excludeCliente bool) {
	data, err := json.Marshal(WSEvent{Type: eventType, Payload: payload})
	if err != nil {
		return
	}

	var stale []*Client
	h.mu.RLock()
	if tenantClients, ok := h.clients[tenantID]; ok {
		for _, userClients := range tenantClients {
			for client := range userClients {
				if excludeCliente && strings.EqualFold(strings.TrimSpace(client.Role), "cliente") {
					continue
				}
				if client.Send == nil {
					continue
				}
				select {
				case client.Send <- data:
				default:
					stale = append(stale, client)
				}
			}
		}
	}
	h.mu.RUnlock()

	h.evictClients(stale)
}

// GetTenantUserIDs returns all connected user IDs for a given tenant
func (h *Hub) GetTenantUserIDs(tenantID string) []string {
	h.mu.RLock()
	defer h.mu.RUnlock()

	tenantClients, ok := h.clients[tenantID]
	if !ok {
		return nil
	}

	userIDs := make([]string, 0, len(tenantClients))
	for userID := range tenantClients {
		userIDs = append(userIDs, userID)
	}
	return userIDs
}

// IsUserOnline reports whether the user has at least one active WebSocket
// connection for the tenant. Used by the transactional email notifier to
// suppress emails for users who are seeing the in-app notification in real
// time (docs/features/comunicacao/notificacoes-email-beta.md, regra 2).
func (h *Hub) IsUserOnline(tenantID string, userID string) bool {
	if h == nil || userID == "" {
		return false
	}
	h.mu.RLock()
	defer h.mu.RUnlock()

	if tenantID != "" {
		if tenantClients, ok := h.clients[tenantID]; ok {
			if userClients, ok := tenantClients[userID]; ok && len(userClients) > 0 {
				return true
			}
		}
	}
	// Cliente do portal OTP conecta com tenant_id == account_id (ou role == "cliente"):
	if selfClients, ok := h.clients[userID]; ok {
		if userClients, ok := selfClients[userID]; ok && len(userClients) > 0 {
			return true
		}
	}
	for _, tenantClients := range h.clients {
		for client := range tenantClients[userID] {
			if strings.EqualFold(strings.TrimSpace(client.Role), "cliente") {
				return true
			}
		}
	}
	return false
}

const (
	wsWriteWait      = 10 * time.Second
	wsPongWait       = 60 * time.Second
	wsPingPeriod     = (wsPongWait * 9) / 10
	wsMaxMessageSize = 64 * 1024
)

// Write pump for a client
func (c *Client) WritePump() {
	ticker := time.NewTicker(wsPingPeriod)
	defer func() {
		ticker.Stop()
		if c.Conn != nil {
			_ = c.Conn.Close()
		}
	}()
	for {
		select {
		case message, ok := <-c.Send:
			if c.Conn != nil {
				_ = c.Conn.SetWriteDeadline(time.Now().Add(wsWriteWait))
			}
			if !ok {
				if c.Conn != nil {
					_ = c.Conn.WriteMessage(websocket.CloseMessage, []byte{})
				}
				return
			}
			w, err := c.Conn.NextWriter(websocket.TextMessage)
			if err != nil {
				return
			}
			_, _ = w.Write(message)

			// Add queued chat messages to the current websocket message
			n := len(c.Send)
			for i := 0; i < n; i++ {
				_, _ = w.Write([]byte{'\n'})
				_, _ = w.Write(<-c.Send)
			}

			if err := w.Close(); err != nil {
				return
			}
		case <-ticker.C:
			if c.Conn == nil {
				return
			}
			_ = c.Conn.SetWriteDeadline(time.Now().Add(wsWriteWait))
			if err := c.Conn.WriteMessage(websocket.PingMessage, nil); err != nil {
				return
			}
		}
	}
}

// Read pump for a client (handles ping/pong deadlines, max payload size and disconnects)
func (c *Client) ReadPump() {
	defer func() {
		if c.Hub != nil {
			c.Hub.Unregister <- c
		}
		if c.Conn != nil {
			_ = c.Conn.Close()
		}
	}()
	if c.Conn == nil {
		return
	}
	c.Conn.SetReadLimit(wsMaxMessageSize)
	_ = c.Conn.SetReadDeadline(time.Now().Add(wsPongWait))
	c.Conn.SetPongHandler(func(string) error {
		return c.Conn.SetReadDeadline(time.Now().Add(wsPongWait))
	})
	for {
		if _, _, err := c.Conn.ReadMessage(); err != nil {
			break
		}
	}
}
