import os
import re

filepath = 'toca-auth/internal/api/v1/handlers/auth_handler.go'

with open(filepath, 'r') as f:
    content = f.read()

content = content.replace('h.authService.Register', 'h.regService.Register')
content = content.replace('h.authService.CreateCompany', 'h.companyService.CreateCompany')
content = content.replace('h.authService.GetCompany', 'h.companyService.GetCompany')
content = content.replace('h.authService.UpdateCompanyAccount', 'h.companyService.UpdateCompanyAccount')
content = content.replace('h.authService.AddUserToCompany', 'h.companyService.AddUserToCompany')
content = content.replace('h.authService.GetUserCompanies', 'h.companyService.GetUserCompanies')
content = content.replace('h.authService.CreateInvitation', 'h.invitationService.CreateInvitation')
content = content.replace('h.authService.ListCompanyMembers', 'h.companyService.ListCompanyMembers')
content = content.replace('h.authService.RemoveMemberFromCompany', 'h.companyService.RemoveMemberFromCompany')
content = content.replace('h.authService.ListInvitations', 'h.invitationService.ListInvitations')
content = content.replace('h.authService.ResendInvitation', 'h.invitationService.ResendInvitation')
content = content.replace('h.authService.CancelInvitation', 'h.invitationService.CancelInvitation')
content = content.replace('h.authService.GetInvitation', 'h.invitationService.GetInvitation')
content = content.replace('h.authService.AcceptPublicInvitation', 'h.invitationService.AcceptPublicInvitation')
content = content.replace('h.authService.AcceptInvitation', 'h.invitationService.AcceptInvitation')
content = content.replace('h.authService.GetPreferences', 'h.prefsService.GetPreferences')
content = content.replace('h.authService.UpdatePreferences', 'h.prefsService.UpdatePreferences')
content = content.replace('h.authService.ForgotPassword', 'h.passwordService.ForgotPassword')
content = content.replace('h.authService.ResetPassword', 'h.passwordService.ResetPassword')
content = content.replace('h.authService.VerifyPasswordResetToken', 'h.passwordService.VerifyPasswordResetToken')
content = content.replace('h.authService.ChangePassword', 'h.passwordService.ChangePassword')

# Add missing fields to struct and NewAuthHandler
content = re.sub(
    r'type AuthHandler struct \{\s+authService\s+\*service\.AuthService\s+\}',
    'type AuthHandler struct {\n\tauthService *service.AuthService\n\tregService *service.RegistrationService\n\tcompanyService *service.CompanyService\n\tinvitationService *service.InvitationService\n\tprefsService *service.PreferencesService\n\tpasswordService *service.PasswordService\n}',
    content
)

content = re.sub(
    r'func NewAuthHandler\(authService \*service\.AuthService\) \*AuthHandler \{\s+return &AuthHandler\{\s+authService:\s+authService,\s+\}\s+\}',
    'func NewAuthHandler(\n\tauthService *service.AuthService,\n\tregService *service.RegistrationService,\n\tcompanyService *service.CompanyService,\n\tinvitationService *service.InvitationService,\n\tprefsService *service.PreferencesService,\n\tpasswordService *service.PasswordService,\n) *AuthHandler {\n\treturn &AuthHandler{\n\t\tauthService: authService,\n\t\tregService: regService,\n\t\tcompanyService: companyService,\n\t\tinvitationService: invitationService,\n\t\tprefsService: prefsService,\n\t\tpasswordService: passwordService,\n\t}\n}',
    content
)

with open(filepath, 'w') as f:
    f.write(content)

print("AuthHandler updated successfully.")
