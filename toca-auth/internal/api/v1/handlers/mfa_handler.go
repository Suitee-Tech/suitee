package handlers

import (
	"errors"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	domainAuth "github.com/oginoino/toca-auth/internal/domain/auth"
	"github.com/oginoino/toca-auth/internal/service"
	"github.com/oginoino/toca/pkg/response"
	"github.com/oginoino/toca/pkg/validation"
)

type MFAHandler struct {
	mfaSvc      *service.MFAService
	authHandler *AuthHandler
}

func NewMFAHandler(mfaSvc *service.MFAService, authHandler *AuthHandler) *MFAHandler {
	return &MFAHandler{mfaSvc: mfaSvc, authHandler: authHandler}
}

type verify2FARequest struct {
	ChallengeToken string `json:"challenge_token" binding:"required"`
	Method         string `json:"method" binding:"required"`
	Code           string `json:"code" binding:"required"`
	IsPortal       bool   `json:"is_portal"`
}

type challengeTokenRequest struct {
	ChallengeToken string `json:"challenge_token"`
	SetupToken     string `json:"setup_token"`
}

type confirmTOTPRequest struct {
	SetupToken string `json:"setup_token"`
	Code       string `json:"code" binding:"required"`
	DeviceName string `json:"device_name"`
}

type confirmEmail2FARequest struct {
	SetupToken string `json:"setup_token"`
	Code       string `json:"code" binding:"required"`
}

type stepUpMFARequest struct {
	CurrentPassword string `json:"current_password"`
	SecurityCode    string `json:"security_code"`
}

func (h *MFAHandler) VerifyLogin(c *gin.Context) {
	var req verify2FARequest
	if !validation.BindJSON(c, &req) {
		return
	}
	tokens, isPortal, err := h.mfaSvc.VerifyLoginChallengeWithScope(c.Request.Context(), req.ChallengeToken, req.Method, req.Code)
	if err != nil {
		h.respondMFAError(c, err)
		return
	}
	h.authHandler.respondWithTokens(c, "Two-factor verification successful", tokens, http.StatusOK, isPortal)
}

func (h *MFAHandler) SendChallengeEmailCode(c *gin.Context) {
	var req challengeTokenRequest
	if !validation.BindJSON(c, &req) {
		return
	}
	tok := strings.TrimSpace(req.ChallengeToken)
	if tok == "" {
		tok = strings.TrimSpace(req.SetupToken)
	}
	if tok == "" {
		response.ValidationError(c, "challenge_token or setup_token is required")
		return
	}
	if err := h.mfaSvc.SendChallengeEmailCode(c.Request.Context(), tok); err != nil {
		h.respondMFAError(c, err)
		return
	}
	response.Success(c, "Código de segurança enviado para o e-mail cadastrado.", nil)
}

func (h *MFAHandler) InitTOTPSetupPublic(c *gin.Context) {
	var req challengeTokenRequest
	if !validation.BindJSON(c, &req) {
		return
	}
	if strings.TrimSpace(req.SetupToken) == "" {
		response.ValidationError(c, "setup_token is required")
		return
	}
	out, err := h.mfaSvc.InitTOTPSetup(c.Request.Context(), "", "", req.SetupToken)
	if err != nil {
		h.respondMFAError(c, err)
		return
	}
	response.Success(c, "TOTP setup initialized", out)
}

func (h *MFAHandler) ConfirmTOTPSetupPublic(c *gin.Context) {
	var req confirmTOTPRequest
	if !validation.BindJSON(c, &req) {
		return
	}
	if strings.TrimSpace(req.SetupToken) == "" {
		response.ValidationError(c, "setup_token is required")
		return
	}
	out, err := h.mfaSvc.ConfirmTOTPSetup(c.Request.Context(), "", "", req.SetupToken, req.Code, req.DeviceName)
	if err != nil {
		h.respondMFAError(c, err)
		return
	}
	if out.Tokens != nil {
		h.authHandler.setRefreshTokenCookie(c, out.Tokens.RefreshToken, out.IsPortal)
	}
	body := gin.H{
		"enabled":        out.Enabled,
		"method":         out.Method,
		"recovery_codes": out.RecoveryCodes,
		"is_portal":      out.IsPortal,
	}
	if out.Tokens != nil {
		body["access_token"] = out.Tokens.AccessToken
	}
	response.Success(c, "Autenticação em duas etapas configurada com sucesso", body)
}

func (h *MFAHandler) RequestEmailSetupPublic(c *gin.Context) {
	var req challengeTokenRequest
	if !validation.BindJSON(c, &req) {
		return
	}
	if strings.TrimSpace(req.SetupToken) == "" {
		response.ValidationError(c, "setup_token is required")
		return
	}
	if err := h.mfaSvc.RequestEmail2FAEnable(c.Request.Context(), "", "", req.SetupToken); err != nil {
		h.respondMFAError(c, err)
		return
	}
	response.Success(c, "Código de confirmação enviado por e-mail.", nil)
}

func (h *MFAHandler) ConfirmEmailSetupPublic(c *gin.Context) {
	var req confirmEmail2FARequest
	if !validation.BindJSON(c, &req) {
		return
	}
	if strings.TrimSpace(req.SetupToken) == "" {
		response.ValidationError(c, "setup_token is required")
		return
	}
	out, err := h.mfaSvc.ConfirmEmail2FAEnable(c.Request.Context(), "", "", req.SetupToken, req.Code)
	if err != nil {
		h.respondMFAError(c, err)
		return
	}
	if out.Tokens != nil {
		h.authHandler.setRefreshTokenCookie(c, out.Tokens.RefreshToken, out.IsPortal)
	}
	body := gin.H{
		"enabled":        out.Enabled,
		"method":         out.Method,
		"recovery_codes": out.RecoveryCodes,
		"is_portal":      out.IsPortal,
	}
	if out.Tokens != nil {
		body["access_token"] = out.Tokens.AccessToken
	}
	response.Success(c, "Autenticação em duas etapas configurada com sucesso", body)
}

func (h *MFAHandler) GetStatus(c *gin.Context) {
	accountID := c.GetString("user_id")
	if accountID == "" {
		response.Unauthorized(c, "User not authenticated")
		return
	}
	status, err := h.mfaSvc.GetMFAStatus(c.Request.Context(), accountID)
	if err != nil {
		h.respondMFAError(c, err)
		return
	}
	response.Success(c, "2FA status retrieved", status)
}

func (h *MFAHandler) InitTOTPSetup(c *gin.Context) {
	accountID := c.GetString("user_id")
	if accountID == "" {
		response.Unauthorized(c, "User not authenticated")
		return
	}
	accessToken := c.GetString("auth_token")
	out, err := h.mfaSvc.InitTOTPSetup(c.Request.Context(), accountID, accessToken, "")
	if err != nil {
		h.respondMFAError(c, err)
		return
	}
	response.Success(c, "TOTP setup initialized", out)
}

func (h *MFAHandler) ConfirmTOTPSetup(c *gin.Context) {
	accountID := c.GetString("user_id")
	if accountID == "" {
		response.Unauthorized(c, "User not authenticated")
		return
	}
	var req confirmTOTPRequest
	if !validation.BindJSON(c, &req) {
		return
	}
	accessToken := c.GetString("auth_token")
	out, err := h.mfaSvc.ConfirmTOTPSetup(c.Request.Context(), accountID, accessToken, "", req.Code, req.DeviceName)
	if err != nil {
		h.respondMFAError(c, err)
		return
	}
	response.Success(c, "Autenticação em duas etapas via aplicativo ativada", out)
}

func (h *MFAHandler) RequestEmailEnable(c *gin.Context) {
	accountID := c.GetString("user_id")
	if accountID == "" {
		response.Unauthorized(c, "User not authenticated")
		return
	}
	accessToken := c.GetString("auth_token")
	if err := h.mfaSvc.RequestEmail2FAEnable(c.Request.Context(), accountID, accessToken, ""); err != nil {
		h.respondMFAError(c, err)
		return
	}
	response.Success(c, "Código de confirmação enviado por e-mail.", nil)
}

func (h *MFAHandler) ConfirmEmailEnable(c *gin.Context) {
	accountID := c.GetString("user_id")
	if accountID == "" {
		response.Unauthorized(c, "User not authenticated")
		return
	}
	var req confirmEmail2FARequest
	if !validation.BindJSON(c, &req) {
		return
	}
	accessToken := c.GetString("auth_token")
	out, err := h.mfaSvc.ConfirmEmail2FAEnable(c.Request.Context(), accountID, accessToken, "", req.Code)
	if err != nil {
		h.respondMFAError(c, err)
		return
	}
	response.Success(c, "Autenticação em duas etapas por e-mail ativada", out)
}

func (h *MFAHandler) RegenerateRecoveryCodes(c *gin.Context) {
	accountID := c.GetString("user_id")
	if accountID == "" {
		response.Unauthorized(c, "User not authenticated")
		return
	}
	var req stepUpMFARequest
	if !validation.BindJSON(c, &req) {
		return
	}
	codes, err := h.mfaSvc.RegenerateRecoveryCodes(c.Request.Context(), accountID, req.CurrentPassword, req.SecurityCode)
	if err != nil {
		h.respondMFAError(c, err)
		return
	}
	response.Success(c, "Códigos de recuperação regenerados", gin.H{"recovery_codes": codes})
}

func (h *MFAHandler) Disable2FA(c *gin.Context) {
	accountID := c.GetString("user_id")
	if accountID == "" {
		response.Unauthorized(c, "User not authenticated")
		return
	}
	var req stepUpMFARequest
	if !validation.BindJSON(c, &req) {
		return
	}
	if err := h.mfaSvc.Disable2FA(c.Request.Context(), accountID, req.CurrentPassword, req.SecurityCode); err != nil {
		h.respondMFAError(c, err)
		return
	}
	response.Success(c, "Autenticação em duas etapas desativada", gin.H{"enabled": false})
}

func (h *MFAHandler) RequestStepUpSecurityCode(c *gin.Context) {
	accountID := c.GetString("user_id")
	if accountID == "" {
		response.Unauthorized(c, "User not authenticated")
		return
	}
	if err := h.mfaSvc.RequestStepUpSecurityCode(c.Request.Context(), accountID); err != nil {
		h.respondMFAError(c, err)
		return
	}
	response.Success(c, "Código de segurança enviado para seu e-mail.", nil)
}

func (h *MFAHandler) respondMFAError(c *gin.Context, err error) {
	switch {
	case errors.Is(err, service.ErrOTPRateLimited), errors.Is(err, domainAuth.ErrTooManyAttempts):
		response.Error(c, http.StatusTooManyRequests, "Muitas tentativas. Aguarde alguns minutos e tente novamente.")
	case errors.Is(err, domainAuth.ErrInvalidMFACode), errors.Is(err, domainAuth.ErrInvalidVerificationCode):
		response.Error(c, http.StatusBadRequest, "Código inválido ou expirado.")
	case errors.Is(err, domainAuth.ErrMFAChallengeExpired):
		response.Error(c, http.StatusGone, "Sessão de verificação expirada. Faça login novamente.")
	case errors.Is(err, domainAuth.ErrStepUpRequired):
		response.Error(c, http.StatusForbidden, "Confirme sua senha atual ou código de segurança para continuar.")
	case errors.Is(err, domainAuth.ErrCompanyRequires2FA):
		response.Error(c, http.StatusForbidden, "Não é possível desativar o 2FA enquanto sua empresa exigir autenticação em duas etapas.")
	case errors.Is(err, service.ErrAccountInactive):
		response.Error(c, http.StatusForbidden, "Conta desativada.")
	case errors.Is(err, service.ErrAuthUpstreamUnavailable):
		response.Error(c, http.StatusServiceUnavailable, "Serviço de autenticação temporariamente indisponível")
	default:
		response.Error(c, http.StatusBadRequest, err.Error())
	}
}
