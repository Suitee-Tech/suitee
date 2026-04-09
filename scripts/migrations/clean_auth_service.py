import os
import re

filepath = 'toca-auth/internal/service/auth_service.go'

with open(filepath, 'r') as f:
    content = f.read()

def extract_and_remove_methods(code, method_names):
    lines = code.split('\n')
    new_lines = []
    i = 0
    in_method_to_remove = False
    brace_count = 0
    
    while i < len(lines):
        line = lines[i]
        
        if not in_method_to_remove:
            matched = False
            for m in method_names:
                if re.search(r'^func\s+\(s\s+\*AuthService\)\s+' + m + r'\(', line):
                    in_method_to_remove = True
                    matched = True
                    brace_count = line.count('{') - line.count('}')
                    break
            
            if matched:
                i += 1
                continue
                
            if line.startswith('type CompanyMemberDetail struct'):
                in_method_to_remove = True
                brace_count = line.count('{') - line.count('}')
                i += 1
                continue
                
            if line.startswith('const maxInvitationsPerDay'):
                i += 1
                continue

            new_lines.append(line)
        else:
            brace_count += line.count('{') - line.count('}')
            if brace_count <= 0:
                in_method_to_remove = False
        i += 1
        
    return '\n'.join(new_lines)

methods = [
    'Register', 'ForgotPassword', 'ResetPassword', 'VerifyPasswordResetToken', 'ChangePassword',
    'CreateInvitation', 'ListInvitations', 'ResendInvitation', 'CancelInvitation', 'GetInvitation',
    'AcceptPublicInvitation', 'AcceptInvitation', 'GetPreferences', 'UpdatePreferences',
    'CreateCompany', 'UpdateCompanyAccount', 'ListCompanyMembers', 'RemoveMemberFromCompany', 'GetUserCompanies'
]

new_content = extract_and_remove_methods(content, methods)

with open(filepath, 'w') as f:
    f.write(new_content)

print("AuthService cleaned up successfully.")
