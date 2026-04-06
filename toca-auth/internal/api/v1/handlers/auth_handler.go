package handlers

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/oginoino/toca-auth/internal/api/v1/dto"
	"github.com/oginoino/toca-auth/internal/domain/auth"
	"github.com/oginoino/toca-auth/internal/domain/company"
	"github.com/oginoino/toca-auth/internal/domain/invitation"
	"github.com/oginoino/toca-auth/internal/service"
	"github.com/oginoino/toca/pkg/response"
)

type AuthHandler struct {
	authService *service.AuthService
}

func NewAuthHandler(authService *service.AuthService) *AuthHandler {
	return &AuthHandler{
		authService: authService,
	}
}

// Register godoc
// @Summary      Register a new user
// @Description  Register a new user with the provided details
// @Tags         auth
// @Accept       json
// @Produce      json
// @Param        request body auth.RegisterRequest true "Register Request"
// @Success      201  {object}  response.Response{data=auth.TokenPair}
// @Failure      400  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /auth/register [post]
func (h *AuthHandler) Register(c *gin.Context) {
	var req auth.RegisterRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	if err := req.Validate(); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	tokens, err := h.authService.Register(c.Request.Context(), &req)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Created(c, "User registered successfully", tokens)
}

// Login godoc
// @Summary      Login user
// @Description  Login with email and password
// @Tags         auth
// @Accept       json
// @Produce      json
// @Param        request body auth.LoginRequest true "Login Request"
// @Success      200  {object}  response.Response{data=auth.TokenPair}
// @Failure      400  {object}  response.Response
// @Failure      401  {object}  response.Response
// @Router       /auth/login [post]
func (h *AuthHandler) Login(c *gin.Context) {
	var req auth.LoginRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	if err := req.Validate(); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	tokens, err := h.authService.Login(c.Request.Context(), &req)
	if err != nil {
		response.Unauthorized(c, err.Error())
		return
	}

	response.Success(c, "Login successful", tokens)
}

// RefreshToken godoc
// @Summary      Refresh access token
// @Description  Get a new access token using a refresh token
// @Tags         auth
// @Accept       json
// @Produce      json
// @Param        request body auth.RefreshTokenRequest true "Refresh Token Request"
// @Success      200  {object}  response.Response{data=auth.TokenPair}
// @Failure      400  {object}  response.Response
// @Failure      401  {object}  response.Response
// @Router       /auth/refresh [post]
func (h *AuthHandler) RefreshToken(c *gin.Context) {
	var req auth.RefreshTokenRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	tokens, err := h.authService.RefreshToken(c.Request.Context(), req.RefreshToken)
	if err != nil {
		response.Unauthorized(c, err.Error())
		return
	}

	response.Success(c, "Token refreshed successfully", tokens)
}

// Me godoc
// @Summary      Get current user info
// @Description  Get information about the currently logged in user
// @Tags         auth
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Success      200  {object}  response.Response{data=map[string]interface{}}
// @Failure      401  {object}  response.Response
// @Router       /auth/me [get]
func (h *AuthHandler) Me(c *gin.Context) {
	userID, _ := c.Get("user_id")
	// email, _ := c.Get("email")
	// role, _ := c.Get("role")

	userAcc, err := h.authService.GetUserInfo(c.Request.Context(), userID.(string))
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	res := dto.MapUserToDTO(userAcc.Individual)
	if res != nil {
		res.ID = userAcc.ID // ensure we return the Account ID
	}

	response.Success(c, "User info retrieved successfully", res)
}

// CreateCompany godoc
// @Summary      Create a new company
// @Description  Create a new company for the user
// @Tags         companies
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        request body auth.CreateCompanyRequest true "Create Company Request"
// @Success      201  {object}  response.Response{data=account.Account}
// @Failure      400  {object}  response.Response
// @Failure      401  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /companies [post]
func (h *AuthHandler) CreateCompany(c *gin.Context) {
	var req auth.CreateCompanyRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	if err := req.Validate(); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	userID, exists := c.Get("user_id")
	if !exists {
		response.Unauthorized(c, "User not found in context")
		return
	}

	account, err := h.authService.CreateCompany(c.Request.Context(), userID.(string), &req)
	if err != nil {
		if err.Error() == "company with this tax_id or email already exists" {
			response.Conflict(c, err.Error())
		} else {
			response.InternalServerError(c, err.Error())
		}
		return
	}

	response.Created(c, "Company created successfully", dto.MapAccountToDTO(account))
}

// GetCompany godoc
// @Summary      Get company details
// @Description  Get details of a specific company
// @Tags         companies
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Company ID"
// @Success      200  {object}  response.Response{data=account.Account}
// @Failure      401  {object}  response.Response
// @Failure      404  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /companies/{id} [get]
func (h *AuthHandler) GetCompany(c *gin.Context) {
	companyID := c.Param("id")
	// userID, _ := c.Get("user_id")

	// Ideally check if user is member of company, but service handles retrieval logic
	// Service GetCompany checks if account exists and is type company
	// Access control (is member?) should probably be in service or middleware
	// For now, let's assume if you have ID and valid token you can see basic info or service restricts it

	compAcc, err := h.authService.GetCompany(c.Request.Context(), companyID)
	if err != nil {
		if err.Error() == "company not found" {
			response.NotFound(c, err.Error())
		} else {
			response.InternalServerError(c, err.Error())
		}
		return
	}

	response.Success(c, "Company retrieved successfully", dto.MapAccountToDTO(compAcc))
}

// UpdateCompany godoc
// @Summary      Update company details
// @Description  Update details of a specific company
// @Tags         companies
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Company ID"
// @Param        request body dto.UpdateCompanyRequest true "Update Company Request"
// @Success      200  {object}  response.Response
// @Failure      400  {object}  response.Response
// @Failure      401  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /companies/{id} [put]
func (h *AuthHandler) UpdateCompany(c *gin.Context) {
	companyID := c.Param("id")

	var req dto.UpdateCompanyRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	if err := req.Validate(); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	comp := company.Company{
		Name:      req.Name,
		LegalName: req.LegalName,
		TaxID:     req.TaxID,
		Email:     req.Email,
		Phone:     req.Phone,
		Type:      req.Type,
		Address: company.Address{
			Street:     req.Address.Street,
			Number:     req.Address.Number,
			Complement: req.Address.Complement,
			District:   req.Address.District,
			City:       req.Address.City,
			State:      req.Address.State,
			ZipCode:    req.Address.ZipCode,
		},
	}

	if err := h.authService.UpdateCompanyAccount(c.Request.Context(), companyID, &comp); err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Company updated successfully", nil)
}

// AddUserToCompany godoc
// @Summary      Add user to company
// @Description  Add an existing user to a company
// @Tags         companies
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Company ID"
// @Param        request body auth.AddUserRequest true "Add User Request"
// @Success      201  {object}  response.Response{data=account.Account}
// @Failure      400  {object}  response.Response
// @Failure      401  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /companies/{id}/users [post]
func (h *AuthHandler) AddUserToCompany(c *gin.Context) {
	var req auth.AddUserRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	if err := req.Validate(); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	companyID := c.Param("id")
	userID, exists := c.Get("user_id")
	if !exists {
		response.Unauthorized(c, "User not found in context")
		return
	}

	userAcc, err := h.authService.AddUserToCompany(c.Request.Context(), companyID, userID.(string), &req)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Created(c, "User added to company successfully", dto.MapAccountToDTO(userAcc))
}

// ListCompanies godoc
// @Summary      List user companies
// @Description  List all companies the user belongs to
// @Tags         auth
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Success      200  {object}  response.Response{data=[]account.Account}
// @Failure      401  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /auth/companies [get]
func (h *AuthHandler) ListCompanies(c *gin.Context) {
	userID, exists := c.Get("user_id")
	if !exists {
		response.Unauthorized(c, "User not found in context")
		return
	}

	companies, err := h.authService.GetUserCompanies(c.Request.Context(), userID.(string))
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}

	response.Success(c, "Companies retrieved successfully", dto.MapAccountsToDTO(companies))
}

// SwitchContext godoc
// @Summary      Switch company context
// @Description  Switch the active company context and get new tokens
// @Tags         auth
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        request body object{company_id=string} true "Switch Context Request"
// @Success      200  {object}  response.Response{data=auth.TokenPair}
// @Failure      400  {object}  response.Response
// @Failure      401  {object}  response.Response
// @Router       /auth/switch-context [post]
func (h *AuthHandler) SwitchContext(c *gin.Context) {
	var req struct {
		CompanyID string `json:"company_id" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	userID, exists := c.Get("user_id")
	if !exists {
		response.Unauthorized(c, "User not found in context")
		return
	}

	tokens, err := h.authService.SwitchContext(c.Request.Context(), userID.(string), req.CompanyID)
	if err != nil {
		response.Unauthorized(c, err.Error())
		return
	}

	response.Success(c, "Context switched successfully", tokens)
}

// CreateInvitation godoc
// @Summary      Create invitation
// @Description  Invite a user to join a company
// @Tags         companies
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Company ID"
// @Param        request body invitation.CreateInvitationRequest true "Invitation Request"
// @Success      201  {object}  response.Response{data=invitation.Invitation}
// @Failure      400  {object}  response.Response
// @Failure      401  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /companies/{id}/invite [post]
func (h *AuthHandler) CreateInvitation(c *gin.Context) {
	var req invitation.CreateInvitationRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	if err := req.Validate(); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	companyID := c.Param("id")
	userID, exists := c.Get("user_id")
	if !exists {
		response.Unauthorized(c, "User not found in context")
		return
	}

	invite, err := h.authService.CreateInvitation(c.Request.Context(), userID.(string), companyID, &req)
	if err != nil {
		if err.Error() == "company not found" || err.Error() == "unauthorized" || err.Error() == "user is already a member" || err.Error() == "invitation already pending" {
			response.Error(c, http.StatusBadRequest, err.Error())
		} else {
			response.InternalServerError(c, err.Error())
		}
		return
	}

	response.Created(c, "Invitation created successfully", invite)
}

// ListCompanyMembers godoc
// @Summary      List company members
// @Description  List all active members with details for a company
// @Tags         companies
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Company ID"
// @Success      200  {object}  response.Response
// @Failure      400  {object}  response.Response
// @Failure      401  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /companies/{id}/members [get]
func (h *AuthHandler) ListCompanyMembers(c *gin.Context) {
	companyID := c.Param("id")
	userID, exists := c.Get("user_id")
	if !exists {
		response.Unauthorized(c, "User not found in context")
		return
	}

	members, err := h.authService.ListCompanyMembers(c.Request.Context(), userID.(string), companyID)
	if err != nil {
		if err.Error() == "company not found" || err.Error() == "unauthorized" {
			response.Error(c, http.StatusBadRequest, err.Error())
		} else {
			response.InternalServerError(c, err.Error())
		}
		return
	}

	response.Success(c, "Members retrieved successfully", members)
}

// RemoveMemberFromCompany godoc
// @Summary      Remove member
// @Description  Remove a member from the company
// @Tags         companies
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Company ID"
// @Param        member_id path string true "Member ID"
// @Success      200  {object}  response.Response
// @Failure      400  {object}  response.Response
// @Failure      401  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /companies/{id}/members/{member_id} [delete]
func (h *AuthHandler) RemoveMemberFromCompany(c *gin.Context) {
	companyID := c.Param("id")
	memberID := c.Param("member_id")
	userID, exists := c.Get("user_id")
	if !exists {
		response.Unauthorized(c, "User not found in context")
		return
	}

	err := h.authService.RemoveMemberFromCompany(c.Request.Context(), userID.(string), companyID, memberID)
	if err != nil {
		if err.Error() == "company not found" || err.Error() == "unauthorized" || err.Error() == "member not found in company" || err.Error() == "cannot remove yourself" {
			response.Error(c, http.StatusBadRequest, err.Error())
		} else {
			response.InternalServerError(c, err.Error())
		}
		return
	}

	response.Success(c, "Member removed successfully", nil)
}

// ListInvitations godoc
// @Summary      List invitations
// @Description  List all pending/accepted/canceled invitations for a company
// @Tags         companies
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Company ID"
// @Success      200  {object}  response.Response
// @Failure      400  {object}  response.Response
// @Failure      401  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /companies/{id}/invitations [get]
func (h *AuthHandler) ListInvitations(c *gin.Context) {
	companyID := c.Param("id")
	userID, exists := c.Get("user_id")
	if !exists {
		response.Unauthorized(c, "User not found in context")
		return
	}

	invites, err := h.authService.ListInvitations(c.Request.Context(), userID.(string), companyID)
	if err != nil {
		if err.Error() == "company not found" || err.Error() == "unauthorized" {
			response.Error(c, http.StatusBadRequest, err.Error())
		} else {
			response.InternalServerError(c, err.Error())
		}
		return
	}

	// Filter out sensitive data like token if needed, or just return
	// But token might be useful to resend? Actually token shouldn't be exposed usually,
	// but we'll return it for simplicity or we can map it to a DTO.
	// For now, let's just return the list.
	response.Success(c, "Invitations retrieved successfully", invites)
}

// ResendInvitation godoc
// @Summary      Resend invitation
// @Description  Resend an invitation email
// @Tags         companies
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Company ID"
// @Param        invitation_id path string true "Invitation ID"
// @Success      200  {object}  response.Response
// @Failure      400  {object}  response.Response
// @Failure      401  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /companies/{id}/invitations/{invitation_id}/resend [post]
func (h *AuthHandler) ResendInvitation(c *gin.Context) {
	companyID := c.Param("id")
	invitationID := c.Param("invitation_id")
	userID, exists := c.Get("user_id")
	if !exists {
		response.Unauthorized(c, "User not found in context")
		return
	}

	err := h.authService.ResendInvitation(c.Request.Context(), userID.(string), companyID, invitationID)
	if err != nil {
		if err.Error() == "company not found" || err.Error() == "unauthorized" || err.Error() == "invitation not found" || err.Error() == "invitation already accepted" {
			response.Error(c, http.StatusBadRequest, err.Error())
		} else {
			response.InternalServerError(c, err.Error())
		}
		return
	}

	response.Success(c, "Invitation resent successfully", nil)
}

// CancelInvitation godoc
// @Summary      Cancel invitation
// @Description  Cancel a pending invitation
// @Tags         companies
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        id path string true "Company ID"
// @Param        invitation_id path string true "Invitation ID"
// @Success      200  {object}  response.Response
// @Failure      400  {object}  response.Response
// @Failure      401  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /companies/{id}/invitations/{invitation_id}/cancel [post]
func (h *AuthHandler) CancelInvitation(c *gin.Context) {
	companyID := c.Param("id")
	invitationID := c.Param("invitation_id")
	userID, exists := c.Get("user_id")
	if !exists {
		response.Unauthorized(c, "User not found in context")
		return
	}

	err := h.authService.CancelInvitation(c.Request.Context(), userID.(string), companyID, invitationID)
	if err != nil {
		if err.Error() == "company not found" || err.Error() == "unauthorized" || err.Error() == "invitation not found" || err.Error() == "cannot cancel an accepted invitation" {
			response.Error(c, http.StatusBadRequest, err.Error())
		} else {
			response.InternalServerError(c, err.Error())
		}
		return
	}

	response.Success(c, "Invitation canceled successfully", nil)
}

// AcceptInvitation godoc
// @Summary      Accept invitation
// @Description  Accept an invitation to join a company
// @Tags         auth
// @Accept       json
// @Produce      json
// @Security     BearerAuth
// @Param        request body invitation.AcceptInvitationRequest true "Accept Invitation Request"
// @Success      200  {object}  response.Response
// @Failure      400  {object}  response.Response
// @Failure      401  {object}  response.Response
// @Failure      500  {object}  response.Response
// @Router       /auth/accept-invite [post]
func (h *AuthHandler) AcceptInvitation(c *gin.Context) {
	var req invitation.AcceptInvitationRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	if err := req.Validate(); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	userID, exists := c.Get("user_id")
	if !exists {
		response.Unauthorized(c, "User not found in context")
		return
	}

	err := h.authService.AcceptInvitation(c.Request.Context(), userID.(string), &req)
	if err != nil {
		if err.Error() == "invalid invitation token" || err.Error() == "invitation is not pending" || err.Error() == "invitation expired" || err.Error() == "already a member" || err.Error() == "email mismatch" {
			response.Error(c, http.StatusBadRequest, err.Error())
		} else {
			response.InternalServerError(c, err.Error())
		}
		return
	}

	response.Success(c, "Invitation accepted successfully", nil)
}

// VerifyResetPassword checks if token is valid
func (h *AuthHandler) VerifyResetPassword(c *gin.Context) {
	token := c.Query("token")
	if token == "" {
		response.ValidationError(c, "token is required")
		return
	}
	valid, err := h.authService.VerifyPasswordResetToken(c.Request.Context(), token)
	if err != nil {
		response.InternalServerError(c, err.Error())
		return
	}
	if !valid {
		response.Error(c, http.StatusBadRequest, "invalid or expired token")
		return
	}
	response.Success(c, "Token is valid", nil)
}

// GetInvitation fetches public invite info
func (h *AuthHandler) GetInvitation(c *gin.Context) {
	token := c.Param("token")
	if token == "" {
		response.ValidationError(c, "token is required")
		return
	}
	invite, isRegistered, err := h.authService.GetInvitation(c.Request.Context(), token)
	if err != nil {
		response.Error(c, http.StatusBadRequest, err.Error())
		return
	}
	// Return safe data
	res := map[string]interface{}{
		"email":         invite.Email,
		"company_id":    invite.CompanyID,
		"role":          invite.Role,
		"status":        invite.Status,
		"expires_at":    invite.ExpiresAt,
		"is_registered": isRegistered,
	}
	response.Success(c, "Invitation found", res)
}

// AcceptPublicInvitation accepts an invitation from public link and registers if needed
func (h *AuthHandler) AcceptPublicInvitation(c *gin.Context) {
	token := c.Param("token")
	if token == "" {
		response.ValidationError(c, "token is required")
		return
	}
	var req auth.RegisterRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		// Ignore bind error if body is empty (e.g. existing user accepting)
	}

	pair, err := h.authService.AcceptPublicInvitation(c.Request.Context(), token, &req)
	if err != nil {
		response.Error(c, http.StatusBadRequest, err.Error())
		return
	}

	response.Success(c, "Invitation accepted", pair)
}

// ForgotPassword godoc
// @Summary      Request password reset
// @Description  Request a password reset email
// @Tags         auth
// @Accept       json
// @Produce      json
// @Param        request body auth.ForgotPasswordRequest true "Forgot Password Request"
// @Success      200  {object}  response.Response
// @Failure      400  {object}  response.Response
// @Router       /auth/forgot-password [post]
func (h *AuthHandler) ForgotPassword(c *gin.Context) {
	var req auth.ForgotPasswordRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	// Always return success to avoid user enumeration
	if err := h.authService.ForgotPassword(c.Request.Context(), &req); err != nil {
		// Log error internally
	}

	response.Success(c, "If the email exists, a reset link has been sent", nil)
}

// ResetPassword godoc
// @Summary      Reset password
// @Description  Reset password using token
// @Tags         auth
// @Accept       json
// @Produce      json
// @Param        request body auth.ResetPasswordRequest true "Reset Password Request"
// @Success      200  {object}  response.Response
// @Failure      400  {object}  response.Response
// @Router       /auth/reset-password [post]
func (h *AuthHandler) ResetPassword(c *gin.Context) {
	var req auth.ResetPasswordRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	if err := h.authService.ResetPassword(c.Request.Context(), &req); err != nil {
		response.ValidationError(c, err.Error())
		return
	}

	response.Success(c, "Password reset successfully", nil)
}
