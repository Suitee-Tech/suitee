package service

import (
	"encoding/json"
	"sync"

	"github.com/gorilla/websocket"
	"github.com/oginoino/toca/toca-comm/internal/domain/message"
)

// Client represents an active WebSocket connection
type Client struct {
	Hub      *Hub
	Conn     *websocket.Conn
	Send     chan []byte
	TenantID string
	UserID   string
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

	mu sync.RWMutex
}

func NewHub() *Hub {
	return &Hub{
		clients:    make(map[string]map[string]map[*Client]bool),
		Register:   make(chan *Client),
		Unregister: make(chan *Client),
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
			if _, ok := h.clients[client.TenantID][client.UserID][client]; ok {
				delete(h.clients[client.TenantID][client.UserID], client)
				close(client.Send)
				if len(h.clients[client.TenantID][client.UserID]) == 0 {
					delete(h.clients[client.TenantID], client.UserID)
				}
				if len(h.clients[client.TenantID]) == 0 {
					delete(h.clients, client.TenantID)
				}
			}
			h.mu.Unlock()
		}
	}
}

// WSEvent represents an event to be sent over WebSocket
type WSEvent struct {
	Type    string      `json:"type"`
	Payload interface{} `json:"payload"`
}

// BroadcastMessage sends a message to specific users within a tenant
func (h *Hub) BroadcastMessage(tenantID string, userIDs []string, msg *message.Message) {
	event := WSEvent{
		Type:    "new_message",
		Payload: msg,
	}

	data, err := json.Marshal(event)
	if err != nil {
		return
	}

	h.mu.RLock()
	defer h.mu.RUnlock()

	tenantClients, ok := h.clients[tenantID]
	if !ok {
		return
	}

	for _, userID := range userIDs {
		if userClients, ok := tenantClients[userID]; ok {
			for client := range userClients {
				select {
				case client.Send <- data:
				default:
					close(client.Send)
					delete(userClients, client)
				}
			}
		}
	}
}

// BroadcastEvent sends a generic event to specific users within a tenant
func (h *Hub) BroadcastEvent(tenantID string, userIDs []string, eventType string, payload interface{}) {
	event := WSEvent{
		Type:    eventType,
		Payload: payload,
	}

	data, err := json.Marshal(event)
	if err != nil {
		return
	}

	h.mu.RLock()
	defer h.mu.RUnlock()

	tenantClients, ok := h.clients[tenantID]
	if !ok {
		return
	}

	for _, userID := range userIDs {
		if userClients, ok := tenantClients[userID]; ok {
			for client := range userClients {
				select {
				case client.Send <- data:
				default:
					close(client.Send)
					delete(userClients, client)
				}
			}
		}
	}
}

// Write pump for a client
func (c *Client) WritePump() {
	defer func() {
		c.Conn.Close()
	}()
	for {
		select {
		case message, ok := <-c.Send:
			if !ok {
				// The hub closed the channel
				c.Conn.WriteMessage(websocket.CloseMessage, []byte{})
				return
			}

			w, err := c.Conn.NextWriter(websocket.TextMessage)
			if err != nil {
				return
			}
			w.Write(message)

			// Add queued chat messages to the current websocket message
			n := len(c.Send)
			for i := 0; i < n; i++ {
				w.Write([]byte{'\n'})
				w.Write(<-c.Send)
			}

			if err := w.Close(); err != nil {
				return
			}
		}
	}
}

// Read pump for a client (mainly to handle ping/pong and disconnects)
func (c *Client) ReadPump() {
	defer func() {
		c.Hub.Unregister <- c
		c.Conn.Close()
	}()
	for {
		_, _, err := c.Conn.ReadMessage()
		if err != nil {
			break
		}
	}
}