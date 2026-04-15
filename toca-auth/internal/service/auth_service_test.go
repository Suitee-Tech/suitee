package service

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"testing"
	"time"

	"github.com/oginoino/toca-auth/internal/app"
	"github.com/oginoino/toca-auth/internal/domain/account"
	"github.com/oginoino/toca-auth/internal/domain/auth"
	domainEvents "github.com/oginoino/toca-auth/internal/domain/events"
	"github.com/oginoino/toca-auth/internal/domain/user"
	pkgconfig "github.com/oginoino/toca/pkg/config"
	pkgevents "github.com/oginoino/toca/pkg/events"
)

type fakeEventBus struct {
	published []pkgevents.Event
}

func (b *fakeEventBus) Publish(ctx context.Context, event pkgevents.Event) error {
	b.published = append(b.published, event)
	return nil
}

func (b *fakeEventBus) Subscribe(eventName string, handler pkgevents.EventHandler) error {
	return nil
}

func (b *fakeEventBus) SubscribeWithQueue(queueName string, eventName string, handler pkgevents.EventHandler) error {
	return nil
}

type fakeCredentialRepo struct {
	byEmail map[string]*auth.Credential
}

func (r *fakeCredentialRepo) Create(ctx context.Context, cred *auth.Credential) error {
	panic("unexpected Create")
}

func (r *fakeCredentialRepo) GetByEmail(ctx context.Context, email string) (*auth.Credential, error) {
	if r.byEmail == nil {
		return nil, nil
	}
	return r.byEmail[email], nil
}

func (r *fakeCredentialRepo) GetByAccountID(ctx context.Context, accountID string) (*auth.Credential, error) {
	return nil, nil
}

func (r *fakeCredentialRepo) UpdatePassword(ctx context.Context, email, passwordHash string) error {
	return nil
}

func (r *fakeCredentialRepo) VerifyEmail(ctx context.Context, email string) error {
	return nil
}

type fakeAccountRepo struct {
	byID        map[string]*account.Account
	byPhoneNorm map[string]*account.Account
}

func (r *fakeAccountRepo) Create(ctx context.Context, acc *account.Account) error {
	panic("unexpected Create")
}

func (r *fakeAccountRepo) GetByID(ctx context.Context, id string) (*account.Account, error) {
	if r.byID == nil {
		return nil, nil
	}
	return r.byID[id], nil
}

func (r *fakeAccountRepo) GetByIndividualPhone(ctx context.Context, phone string) (*account.Account, error) {
	if r.byPhoneNorm == nil {
		return nil, nil
	}
	return r.byPhoneNorm[normalizePhone(phone)], nil
}

func (r *fakeAccountRepo) Update(ctx context.Context, acc *account.Account) error {
	return nil
}

func (r *fakeAccountRepo) GetCompaniesByMemberID(ctx context.Context, memberID string) ([]*account.Account, error) {
	return nil, nil
}

func (r *fakeAccountRepo) GetCompanyByTaxIDOrEmail(ctx context.Context, taxID, email string) (*account.Account, error) {
	return nil, nil
}

type redisItem struct {
	value     string
	expiresAt time.Time
}

type fakeRedis struct {
	mu    sync.Mutex
	items map[string]redisItem
}

func newFakeRedis() *fakeRedis {
	return &fakeRedis{items: map[string]redisItem{}}
}

func (r *fakeRedis) Set(ctx context.Context, key string, value interface{}, ttl time.Duration) error {
	r.mu.Lock()
	defer r.mu.Unlock()

	var exp time.Time
	if ttl > 0 {
		exp = time.Now().Add(ttl)
	}
	r.items[key] = redisItem{value: fmt.Sprint(value), expiresAt: exp}
	return nil
}

func (r *fakeRedis) Get(ctx context.Context, key string) (string, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	item, ok := r.items[key]
	if !ok {
		return "", errors.New("key not found")
	}
	if !item.expiresAt.IsZero() && time.Now().After(item.expiresAt) {
		delete(r.items, key)
		return "", errors.New("key expired")
	}
	return item.value, nil
}

func (r *fakeRedis) Delete(ctx context.Context, keys ...string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	for _, k := range keys {
		delete(r.items, k)
	}
	return nil
}

func (r *fakeRedis) Exists(ctx context.Context, key string) (bool, error) {
	_, err := r.Get(ctx, key)
	if err != nil {
		return false, nil
	}
	return true, nil
}

func newTestAuthService(t *testing.T, accRepo account.Repository, credRepo auth.Repository, bus pkgevents.EventBus) (*AuthService, *fakeRedis) {
	t.Helper()

	redis := newFakeRedis()

	cfg := &app.Config{
		BaseConfig: pkgconfig.BaseConfig{
			JWT: pkgconfig.JWTConfig{
				Secret:                 "test-secret",
				Issuer:                 "toca-auth-test",
				Audience:               "toca-auth-test-aud",
				AccessTokenExpiration:  15 * time.Minute,
				RefreshTokenExpiration: 24 * time.Hour,
			},
		},
	}

	svc := &AuthService{
		accountRepo:    accRepo,
		credentialRepo: credRepo,
		redis:          redis,
		eventBus:       bus,
		config:         cfg,
	}

	return svc, redis
}

func TestRequestOTP_RegisteredEmail_StoresCodeAndPublishesEvent(t *testing.T) {
	ctx := context.Background()
	bus := &fakeEventBus{}

	acc := &account.Account{
		ID:   "acc1",
		Type: account.AccountTypeIndividual,
		Individual: &user.User{
			FullName:  "Cliente Teste",
			AvatarURL: "",
		},
	}
	accRepo := &fakeAccountRepo{byID: map[string]*account.Account{"acc1": acc}}
	credRepo := &fakeCredentialRepo{byEmail: map[string]*auth.Credential{
		"client@example.com": {AccountID: "acc1", Email: "client@example.com", Role: "user"},
	}}

	svc, redis := newTestAuthService(t, accRepo, credRepo, bus)

	if err := svc.RequestOTP(ctx, "client@example.com", "email"); err != nil {
		t.Fatalf("RequestOTP error: %v", err)
	}

	code, err := redis.Get(ctx, "otp:client:client@example.com")
	if err != nil || len(code) != 6 {
		t.Fatalf("expected 6-digit code in redis, got %q (err=%v)", code, err)
	}

	if len(bus.published) != 1 {
		t.Fatalf("expected 1 event published, got %d", len(bus.published))
	}
	if _, ok := bus.published[0].(domainEvents.OTPRequestedEvent); !ok {
		t.Fatalf("expected OTPRequestedEvent, got %T", bus.published[0])
	}
}

func TestRequestOTP_UnregisteredEmail_SilentSuccess_NoCode_NoEvent(t *testing.T) {
	ctx := context.Background()
	bus := &fakeEventBus{}

	svc, redis := newTestAuthService(t, &fakeAccountRepo{}, &fakeCredentialRepo{}, bus)

	if err := svc.RequestOTP(ctx, "unknown@example.com", "email"); err != nil {
		t.Fatalf("RequestOTP error: %v", err)
	}

	exists, _ := redis.Exists(ctx, "otp:client:unknown@example.com")
	if exists {
		t.Fatalf("expected no otp key for unregistered contact")
	}
	if len(bus.published) != 0 {
		t.Fatalf("expected no events published, got %d", len(bus.published))
	}
}

func TestRequestOTP_RateLimit_AppliesToUnregisteredContact(t *testing.T) {
	ctx := context.Background()
	bus := &fakeEventBus{}

	svc, _ := newTestAuthService(t, &fakeAccountRepo{}, &fakeCredentialRepo{}, bus)

	if err := svc.RequestOTP(ctx, "unknown@example.com", "email"); err != nil {
		t.Fatalf("RequestOTP error: %v", err)
	}
	if err := svc.RequestOTP(ctx, "unknown@example.com", "email"); err == nil {
		t.Fatalf("expected rate limit error, got nil")
	}
}

func TestRequestOTP_RegisteredPhone_UsesPhoneLookup(t *testing.T) {
	ctx := context.Background()
	bus := &fakeEventBus{}

	acc := &account.Account{
		ID:   "acc1",
		Type: account.AccountTypeIndividual,
		Individual: &user.User{
			FullName:  "Cliente Teste",
			AvatarURL: "",
			Phone:     "11987654321",
		},
	}
	accRepo := &fakeAccountRepo{
		byID:        map[string]*account.Account{"acc1": acc},
		byPhoneNorm: map[string]*account.Account{normalizePhone("11987654321"): acc},
	}

	svc, redis := newTestAuthService(t, accRepo, &fakeCredentialRepo{}, bus)

	contact := "(11) 98765-4321"
	if err := svc.RequestOTP(ctx, contact, "whatsapp"); err != nil {
		t.Fatalf("RequestOTP error: %v", err)
	}

	code, err := redis.Get(ctx, "otp:client:"+contact)
	if err != nil || len(code) != 6 {
		t.Fatalf("expected 6-digit code in redis, got %q (err=%v)", code, err)
	}
}

func TestVerifyOTP_ValidCode_ReturnsTokenPair_DeletesOTP(t *testing.T) {
	ctx := context.Background()
	bus := &fakeEventBus{}

	acc := &account.Account{
		ID:   "acc1",
		Type: account.AccountTypeIndividual,
		Individual: &user.User{
			FullName:  "Cliente Teste",
			AvatarURL: "",
		},
	}
	accRepo := &fakeAccountRepo{byID: map[string]*account.Account{"acc1": acc}}
	credRepo := &fakeCredentialRepo{byEmail: map[string]*auth.Credential{
		"client@example.com": {AccountID: "acc1", Email: "client@example.com", Role: "user"},
	}}

	svc, redis := newTestAuthService(t, accRepo, credRepo, bus)

	if err := svc.RequestOTP(ctx, "client@example.com", "email"); err != nil {
		t.Fatalf("RequestOTP error: %v", err)
	}
	code, _ := redis.Get(ctx, "otp:client:client@example.com")

	tokens, err := svc.VerifyOTP(ctx, "client@example.com", code)
	if err != nil {
		t.Fatalf("VerifyOTP error: %v", err)
	}
	if tokens == nil || tokens.AccessToken == "" || tokens.RefreshToken == "" {
		t.Fatalf("expected token pair")
	}
	exists, _ := redis.Exists(ctx, "otp:client:client@example.com")
	if exists {
		t.Fatalf("expected otp to be deleted after verification")
	}
}

func TestVerifyOTP_ValidCodeButAccountMissing_ReturnsNeutralError(t *testing.T) {
	ctx := context.Background()
	bus := &fakeEventBus{}

	svc, redis := newTestAuthService(t, &fakeAccountRepo{}, &fakeCredentialRepo{}, bus)

	if err := redis.Set(ctx, "otp:client:missing@example.com", "123456", 10*time.Minute); err != nil {
		t.Fatalf("redis set: %v", err)
	}

	_, err := svc.VerifyOTP(ctx, "missing@example.com", "123456")
	if err == nil || err.Error() != "invalid or expired code" {
		t.Fatalf("expected neutral error, got %v", err)
	}
}

func TestVerifyOTP_WrongCode_DoesNotConsumeOTP(t *testing.T) {
	ctx := context.Background()
	bus := &fakeEventBus{}

	svc, redis := newTestAuthService(t, &fakeAccountRepo{}, &fakeCredentialRepo{}, bus)

	if err := redis.Set(ctx, "otp:client:test@example.com", "123456", 10*time.Minute); err != nil {
		t.Fatalf("redis set: %v", err)
	}

	_, err := svc.VerifyOTP(ctx, "test@example.com", "000000")
	if err == nil || err.Error() != "invalid or expired code" {
		t.Fatalf("expected neutral error, got %v", err)
	}
	exists, _ := redis.Exists(ctx, "otp:client:test@example.com")
	if !exists {
		t.Fatalf("expected otp to remain in redis after wrong code")
	}
}

func TestNormalizePhone_Idempotent(t *testing.T) {
	if normalizePhone("(11) 98765-4321") != normalizePhone("11987654321") {
		t.Fatalf("expected normalized phones to match")
	}
}
