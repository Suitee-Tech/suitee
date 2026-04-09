package handlers

import (
	"bytes"
	"fmt"
	"io"
	"net/http"
	"path/filepath"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/oginoino/toca-core/internal/domain/core/settings"
	"github.com/oginoino/toca-core/internal/service"
	"github.com/oginoino/toca/pkg/storage"
)

type SettingsHandler struct {
	settingsService *service.SettingsService
}

func NewSettingsHandler(settingsService *service.SettingsService) *SettingsHandler {
	return &SettingsHandler{
		settingsService: settingsService,
	}
}

// Helper to get tenantID
func getTenantID(c *gin.Context) string {
	return c.GetString("tenant_id")
}

// Company Settings
func (h *SettingsHandler) GetCompanySettings(c *gin.Context) {
	tenantID := getTenantID(c)
	res, err := h.settingsService.GetCompanySettings(c.Request.Context(), tenantID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *SettingsHandler) UpdateCompanySettings(c *gin.Context) {
	tenantID := getTenantID(c)
	var req settings.CompanySettings
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if err := h.settingsService.UpdateCompanySettings(c.Request.Context(), tenantID, &req); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "company settings updated"})
}

func (h *SettingsHandler) UploadLogo(c *gin.Context) {
	tenantID := getTenantID(c)
	
	file, err := c.FormFile("logo")
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "logo file is required"})
		return
	}

	src, err := file.Open()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to open file"})
		return
	}
	defer src.Close()

	head := make([]byte, 512)
	n, err := src.Read(head)
	if err != nil && err != io.EOF {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to read file header"})
		return
	}

	ext, err := storage.Validate("toca-logos", file.Filename, file.Size, head[:n])
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	multiSrc := io.MultiReader(bytes.NewReader(head[:n]), src)
	uniqueFilename := fmt.Sprintf("%s%s", uuid.NewString(), ext)

	logoURL, err := h.settingsService.UploadCompanyLogo(c.Request.Context(), tenantID, uniqueFilename, multiSrc)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"data": gin.H{"logo_url": logoURL}})
}

// Appearance
func (h *SettingsHandler) GetAppearance(c *gin.Context) {
	tenantID := getTenantID(c)
	res, err := h.settingsService.GetAppearance(c.Request.Context(), tenantID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *SettingsHandler) UpdateAppearance(c *gin.Context) {
	tenantID := getTenantID(c)
	var req settings.AppearanceSettings
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if err := h.settingsService.UpdateAppearance(c.Request.Context(), tenantID, &req); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "appearance updated"})
}

// Permissions
func (h *SettingsHandler) GetPermissions(c *gin.Context) {
	tenantID := getTenantID(c)
	res, err := h.settingsService.GetPermissions(c.Request.Context(), tenantID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *SettingsHandler) UpdatePermissions(c *gin.Context) {
	tenantID := getTenantID(c)
	var req settings.RolePermissions
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if err := h.settingsService.UpdatePermissions(c.Request.Context(), tenantID, &req); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "permissions updated"})
}

// Notifications
func (h *SettingsHandler) GetNotifications(c *gin.Context) {
	tenantID := getTenantID(c)
	res, err := h.settingsService.GetNotificationSettings(c.Request.Context(), tenantID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *SettingsHandler) UpdateNotifications(c *gin.Context) {
	tenantID := getTenantID(c)
	var req settings.NotificationSettings
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if err := h.settingsService.UpdateNotificationSettings(c.Request.Context(), tenantID, &req); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "notification settings updated"})
}

// Webhooks
func (h *SettingsHandler) CreateWebhook(c *gin.Context) {
	tenantID := getTenantID(c)
	var req settings.WebhookEndpoint
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if err := h.settingsService.CreateWebhook(c.Request.Context(), tenantID, &req); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusCreated, req)
}

func (h *SettingsHandler) ListWebhooks(c *gin.Context) {
	tenantID := getTenantID(c)
	res, err := h.settingsService.ListWebhooks(c.Request.Context(), tenantID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *SettingsHandler) UpdateWebhook(c *gin.Context) {
	tenantID := getTenantID(c)
	var req settings.WebhookEndpoint
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	req.ID = c.Param("id")
	if err := h.settingsService.UpdateWebhook(c.Request.Context(), tenantID, &req); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "webhook updated"})
}

func (h *SettingsHandler) DeleteWebhook(c *gin.Context) {
	id := c.Param("id")
	if err := h.settingsService.DeleteWebhook(c.Request.Context(), id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "webhook deleted"})
}

// API Keys
func (h *SettingsHandler) CreateAPIKey(c *gin.Context) {
	tenantID := getTenantID(c)
	var req settings.APIKey
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	
	rawKey, err := h.settingsService.GenerateAPIKey(c.Request.Context(), tenantID, &req)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	
	c.JSON(http.StatusCreated, gin.H{
		"api_key": req,
		"raw_key": rawKey, // only returned once
	})
}

func (h *SettingsHandler) ListAPIKeys(c *gin.Context) {
	tenantID := getTenantID(c)
	res, err := h.settingsService.ListAPIKeys(c.Request.Context(), tenantID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *SettingsHandler) RevokeAPIKey(c *gin.Context) {
	id := c.Param("id")
	if err := h.settingsService.RevokeAPIKey(c.Request.Context(), id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"message": "api key revoked"})
}
