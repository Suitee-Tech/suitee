package handlers

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	domainAuth "github.com/oginoino/toca-auth/internal/domain/auth"
	"github.com/oginoino/toca-auth/internal/domain/user"
	"github.com/oginoino/toca-auth/internal/service"
	appcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/pkg/storage"
	"github.com/oginoino/toca/pkg/validation"
	"github.com/oginoino/toca/pkg/virusscan"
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
		response.Unauthorized(c, "unauthorized")
		return
	}

	var req user.User
	if !validation.BindJSON(c, &req) {
		return
	}

	if err := h.authService.UpdateProfile(c.Request.Context(), accountID, &req); err != nil {
		response.InternalError(c, err)
		return
	}

	response.Success(c, "profile updated successfully", nil)
}

type changePasswordReq struct {
	CurrentPassword string `json:"current_password"`
	NewPassword     string `json:"new_password" binding:"required"`
	SecurityCode    string `json:"security_code"`
}

func (h *SettingsHandler) ChangePassword(c *gin.Context) {
	accountID := c.GetString("user_id")
	if accountID == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	var req changePasswordReq
	if !validation.BindJSON(c, &req) {
		return
	}

	if req.CurrentPassword == "" && req.SecurityCode == "" {
		response.ValidationError(c, "current_password or security_code is required")
		return
	}

	if req.CurrentPassword == "" {
		if err := h.passwordService.SetInitialPassword(c.Request.Context(), accountID, req.SecurityCode, req.NewPassword); err != nil {
			switch {
			case isAuthUpstreamUnavailable(err):
				response.Error(c, http.StatusServiceUnavailable, "Serviço de autenticação temporariamente indisponível")
			case errors.Is(err, domainAuth.ErrTooManyAttempts):
				response.Error(c, http.StatusTooManyRequests, "Muitas tentativas inválidas. Aguarde alguns minutos ou solicite um novo código.")
			case errors.Is(err, domainAuth.ErrInvalidMFACode):
				response.Error(c, http.StatusBadRequest, "Código de segurança inválido ou expirado.")
			case errors.Is(err, domainAuth.ErrStepUpRequired):
				response.Error(c, http.StatusForbidden, "Informe o código do aplicativo autenticador ou enviado para seu e-mail.")
			default:
				response.ValidationError(c, err.Error())
			}
			return
		}
		response.Success(c, "password configured successfully", nil)
		return
	}

	// P1/A14: o access token do chamador é necessário para REVOGAR as sessões
	// depois da troca (o Supabase espera o token, não o account id).
	accessToken, _ := appcontext.GetAuthToken(c.Request.Context())
	if accessToken == "" {
		accessToken = c.GetString("auth_token")
	}

	if err := h.passwordService.ChangePassword(c.Request.Context(), accessToken, accountID, req.CurrentPassword, req.NewPassword); err != nil {
		if isAuthUpstreamUnavailable(err) {
			response.Error(c, http.StatusServiceUnavailable, "Serviço de autenticação temporariamente indisponível")
			return
		}
		if errors.Is(err, domainAuth.ErrTooManyAttempts) {
			response.Error(c, http.StatusTooManyRequests, err.Error())
			return
		}
		response.ValidationError(c, err.Error())
		return
	}

	response.Success(c, "password updated successfully", nil)
}

func (h *SettingsHandler) GetPreferences(c *gin.Context) {
	accountID := c.GetString("user_id")
	if accountID == "" {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "unauthorized"})
		return
	}

	prefs, err := h.prefsService.GetPreferences(c.Request.Context(), accountID)
	if err != nil {
		response.InternalError(c, err)
		return
	}

	c.JSON(http.StatusOK, prefs)
}

func (h *SettingsHandler) UpdatePreferences(c *gin.Context) {
	accountID := c.GetString("user_id")
	if accountID == "" {
		response.Unauthorized(c, "unauthorized")
		return
	}

	body, err := io.ReadAll(c.Request.Body)
	if err != nil {
		response.ValidationError(c, "invalid request body")
		return
	}

	var patch map[string]json.RawMessage
	if len(body) > 0 {
		if err := json.Unmarshal(body, &patch); err != nil {
			response.ValidationError(c, err.Error())
			return
		}
	}

	if err := h.prefsService.PatchPreferences(c.Request.Context(), accountID, patch); err != nil {
		response.InternalError(c, err)
		return
	}

	response.Success(c, "preferences updated successfully", nil)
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

	head := make([]byte, 512)
	n, err := src.Read(head)
	if err != nil && err != io.EOF {
		response.InternalServerError(c, "failed to read file header")
		return
	}

	ext, detectedMIME, err := storage.ValidateWithMIME("toca-avatars", file.Filename, file.Size, head[:n])
	if err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	var multiSrc io.Reader = io.MultiReader(bytes.NewReader(head[:n]), src)
	if detectedMIME == "image/svg+xml" {
		multiSrc, err = storage.ValidateSafeSVG(multiSrc)
		if err != nil {
			response.ValidationError(c, err.Error())
			return
		}
	}

	uniqueFilename := fmt.Sprintf("%s%s", uuid.NewString(), ext)

	avatarURL, err := h.authService.UploadAvatar(c.Request.Context(), accountID, uniqueFilename, detectedMIME, multiSrc)
	if err != nil {
		switch {
		case errors.Is(err, virusscan.ErrVirusFound):
			response.Error(c, http.StatusUnprocessableEntity, "file rejected by security scan")
		case errors.Is(err, virusscan.ErrFileTooLarge):
			response.Error(c, http.StatusRequestEntityTooLarge, fmt.Sprintf("file exceeds maximum allowed size of %d MB", virusscan.MaxUploadBytes>>20))
		case errors.Is(err, virusscan.ErrScannerUnavailable):
			response.Error(c, http.StatusServiceUnavailable, "virus scanner temporarily unavailable")
		default:
			response.InternalError(c, err)
		}
		return
	}

	response.Success(c, "Avatar uploaded successfully", gin.H{"avatar_url": avatarURL})
}
