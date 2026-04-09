import os

filepath = 'toca-auth/internal/service/company_service.go'
with open(filepath, 'r') as f:
    content = f.read()

new_method = """
func (s *CompanyService) AddUserToCompany(ctx context.Context, companyID string, userID string, req *auth.AddUserRequest) (*account.Account, error) {
// Simple implementation
compAcc, err := s.accountRepo.GetByID(ctx, companyID)
if err != nil {
return nil, err
}

// Ensure user exists
userAcc, err := s.accountRepo.GetByID(ctx, req.UserID)
if err != nil || userAcc == nil {
return nil, errors.New("user not found")
}

compAcc.Company.Members = append(compAcc.Company.Members, company.CompanyMember{
AccountID: req.UserID,
Profile:   req.Role,
})

if err := s.accountRepo.Update(ctx, compAcc); err != nil {
return nil, err
}

return userAcc, nil
}
"""

with open(filepath, 'a') as f:
    f.write(new_method)

print("Added method to company service")
