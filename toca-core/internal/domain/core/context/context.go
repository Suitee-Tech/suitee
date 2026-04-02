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
	// UserPermissionKey is the key for user permission in context
	UserPermissionKey contextKey = "user_permission"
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

// GetUserPermission retrieves the user permission from the context
func GetUserPermission(ctx context.Context) (string, error) {
	val := ctx.Value(UserPermissionKey)
	if val == nil {
		return "", errors.New("user permission not found in context")
	}
	permission, ok := val.(string)
	if !ok {
		return "", errors.New("user permission is not a string")
	}
	return permission, nil
}

// WithAccountID adds the account ID to the context
func WithAccountID(ctx context.Context, accountID string) context.Context {
	return context.WithValue(ctx, AccountIDKey, accountID)
}

// WithUserRole adds the user role to the context
func WithUserRole(ctx context.Context, role string) context.Context {
	return context.WithValue(ctx, UserRoleKey, role)
}

// WithUserPermission adds the user permission to the context
func WithUserPermission(ctx context.Context, permission string) context.Context {
	return context.WithValue(ctx, UserPermissionKey, permission)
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
