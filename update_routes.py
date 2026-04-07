import os
import re

filepath = 'toca-auth/internal/api/routes/routes.go'

with open(filepath, 'r') as f:
    content = f.read()

content = content.replace(
    'authHandler := handlers.NewAuthHandler(authService)',
    'authHandler := handlers.NewAuthHandler(authService, regService, companyService, invitationService, prefsService, passwordService)'
)

with open(filepath, 'w') as f:
    f.write(content)

print("Auth Routes updated successfully.")
