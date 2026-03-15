package handlers

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca/toca-ops/internal/domain/maintenance"
	"github.com/oginoino/toca/toca-ops/internal/repository/mongodb"
)

type MaintenanceHandler struct {
	repo *mongodb.MaintenanceRepository
}

func NewMaintenanceHandler(repo *mongodb.MaintenanceRepository) *MaintenanceHandler {
	return &MaintenanceHandler{repo: repo}
}

func (h *MaintenanceHandler) Create(c *gin.Context) {
	var ticket maintenance.MaintenanceTicket
	if err := c.ShouldBindJSON(&ticket); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	if err := h.repo.Create(c.Request.Context(), &ticket); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to create ticket"})
		return
	}

	c.JSON(http.StatusCreated, gin.H{"data": ticket})
}

func (h *MaintenanceHandler) GetAll(c *gin.Context) {
	tickets, err := h.repo.FindAll(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to fetch tickets"})
		return
	}
	// Return empty array instead of null if no tickets
	if tickets == nil {
		tickets = []maintenance.MaintenanceTicket{}
	}
	c.JSON(http.StatusOK, gin.H{"data": tickets})
}
