package context

import (
	"context"
	"errors"
)

type contextKey string

const (
	// AccountIDKey is the key for account ID in context
	AccountIDKey contextKey = "account_id"
	// UserRoleKey is the key for user role in context
	UserRoleKey contextKey = "user_role"
	// UserTypeKey is the key for user type in context
	UserTypeKey contextKey = "user_type"
	// UserEmailKey is the key for user email in context
	UserEmailKey contextKey = "user_email"
	// TenantIDKey is the key for tenant ID in context
	TenantIDKey contextKey = "tenant_id"
)

// AppContext defines the interface for accessing context information
type AppContext interface {
	GetAccountID() (string, error)
	GetUserRole() (string, error)
	GetUserType() (string, error)
	GetUserEmail() (string, error)
	GetTenantID() (string, error)
}

// GetAccountID retrieves the account ID from the context
func GetAccountID(ctx context.Context) (string, error) {
	val := ctx.Value(AccountIDKey)
	if val == nil {
		return "", errors.New("account ID not found in context")
	}
	id, ok := val.(string)
	if !ok {
		return "", errors.New("account ID is not a string")
	}
	return id, nil
}

// GetUserRole retrieves the user role from the context
func GetUserRole(ctx context.Context) (string, error) {
	val := ctx.Value(UserRoleKey)
	if val == nil {
		return "", errors.New("user role not found in context")
	}
	role, ok := val.(string)
	if !ok {
		return "", errors.New("user role is not a string")
	}
	return role, nil
}

// WithAccountID adds the account ID to the context
func WithAccountID(ctx context.Context, accountID string) context.Context {
	return context.WithValue(ctx, AccountIDKey, accountID)
}

// WithUserRole adds the user role to the context
func WithUserRole(ctx context.Context, role string) context.Context {
	return context.WithValue(ctx, UserRoleKey, role)
}

// WithUserType adds the user type to the context
func WithUserType(ctx context.Context, userType string) context.Context {
	return context.WithValue(ctx, UserTypeKey, userType)
}

// WithUserEmail adds the user email to the context
func WithUserEmail(ctx context.Context, email string) context.Context {
	return context.WithValue(ctx, UserEmailKey, email)
}

// GetTenantID retrieves the tenant ID from the context
func GetTenantID(ctx context.Context) (string, error) {
	val := ctx.Value(TenantIDKey)
	if val == nil {
		return "", errors.New("tenant ID not found in context")
	}
	id, ok := val.(string)
	if !ok {
		return "", errors.New("tenant ID is not a string")
	}
	return id, nil
}

// WithTenantID adds the tenant ID to the context
func WithTenantID(ctx context.Context, tenantID string) context.Context {
	return context.WithValue(ctx, TenantIDKey, tenantID)
}
