package handlers

import (
	"fmt"
	"net/http"
	"path/filepath"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca-auth/internal/domain/preferences"
	"github.com/oginoino/toca-auth/internal/domain/user"
	"github.com/oginoino/toca-auth/internal/service"
	"github.com/oginoino/toca/pkg/response"
)

type SettingsHandler struct {
	authService     *service.AuthService
	prefsService    *service.PreferencesService
	passwordService *service.PasswordService
}

func NewSettingsHandler(
	authService *service.AuthService,
	prefsService *service.PreferencesService,
	passwordService *service.PasswordService,
) *SettingsHandler {
	return &SettingsHandler{
		authService:     authService,
		prefsService:    prefsService,
		passwordService: passwordService,
	}
}

func (h *SettingsHandler) UpdateProfile(c *gin.Context) {
	accountID := c.GetString("user_id")
	if accountID == "" {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "unauthorized"})
		return
	}

	var req user.User
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	if err := h.authService.UpdateProfile(c.Request.Context(), accountID, &req); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"message": "profile updated successfully"})
}

type changePasswordReq struct {
	CurrentPassword string `json:"current_password" binding:"required"`
	NewPassword     string `json:"new_password" binding:"required"`
}

func (h *SettingsHandler) ChangePassword(c *gin.Context) {
	accountID := c.GetString("user_id")
	if accountID == "" {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "unauthorized"})
		return
	}

	var req changePasswordReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	if err := h.passwordService.ChangePassword(c.Request.Context(), accountID, req.CurrentPassword, req.NewPassword); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"message": "password updated successfully"})
}

func (h *SettingsHandler) GetPreferences(c *gin.Context) {
	accountID := c.GetString("user_id")
	if accountID == "" {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "unauthorized"})
		return
	}

	prefs, err := h.prefsService.GetPreferences(c.Request.Context(), accountID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, prefs)
}

func (h *SettingsHandler) UpdatePreferences(c *gin.Context) {
	accountID := c.GetString("user_id")
	if accountID == "" {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "unauthorized"})
		return
	}

	var req preferences.UserPreferences
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	if err := h.prefsService.UpdatePreferences(c.Request.Context(), accountID, &req); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"message": "preferences updated successfully"})
}

func (h *SettingsHandler) UploadAvatar(c *gin.Context) {
	accountID := c.GetString("user_id")
	if accountID == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	file, err := c.FormFile("avatar")
	if err != nil {
		response.ValidationError(c, "avatar file is required")
		return
	}

	src, err := file.Open()
	if err != nil {
		response.InternalServerError(c, "failed to open file")
		return
	}
	defer src.Close()

	ext := filepath.Ext(file.Filename)
	uniqueFilename := fmt.Sprintf("%s_%d%s", accountID, time.Now().UnixNano(), ext)

	avatarURL, err := h.authService.UploadAvatar(c.Request.Context(), accountID, uniqueFilename, src)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Avatar uploaded successfully", gin.H{"avatar_url": avatarURL})
}
