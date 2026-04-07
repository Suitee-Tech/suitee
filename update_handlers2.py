import os
import re

filepath = 'toca-auth/internal/api/v1/handlers/auth_handler.go'

with open(filepath, 'r') as f:
    content = f.read()

# Fix VerifyResetPassword missing GetInvitation
content = content.replace('invite, isRegistered, err := h.invitationService.GetInvitation', 'invite, isRegistered, err := h.invitationService.GetInvitation')
content = content.replace('pair, err := h.invitationService.AcceptPublicInvitation', 'pair, err := h.invitationService.AcceptPublicInvitation')
content = content.replace('valid, err := h.passwordService.VerifyPasswordResetToken', 'valid, err := h.passwordService.VerifyPasswordResetToken')

with open(filepath, 'w') as f:
    f.write(content)
