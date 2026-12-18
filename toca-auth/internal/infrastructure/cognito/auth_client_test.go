package cognito

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/cognitoidentityprovider"
	"github.com/aws/aws-sdk-go-v2/service/cognitoidentityprovider/types"
	"github.com/oginoino/toca-auth/internal/domain/auth"
	supabaseauth "github.com/oginoino/toca-auth/internal/infrastructure/supabase"
)

func TestCognitoAuthClientImplementsInterface(t *testing.T) {
	t.Parallel()
	var _ supabaseauth.Client = (*AuthClient)(nil)
}

func TestExtractSubFromJWTValidAndAccessFallback(t *testing.T) {
	t.Parallel()
	payload := base64.RawURLEncoding.EncodeToString([]byte(`{"sub":"user-123","email":"test@example.com"}`))
	jwtToken := "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9." + payload + ".sig"

	sub, err := extractSubFromJWT(jwtToken)
	if err != nil {
		t.Fatalf("extractSubFromJWT unexpected error: %v", err)
	}
	if sub != "user-123" {
		t.Fatalf("got sub %q, want %q", sub, "user-123")
	}

	// Em RefreshToken o IdToken pode não vir: deve cair para o sub do AccessToken
	sess, err := authResultToSession(&types.AuthenticationResultType{
		AccessToken: aws.String(jwtToken),
	}, "test@example.com")
	if err != nil {
		t.Fatalf("authResultToSession unexpected error: %v", err)
	}
	if sess.UserID != "user-123" {
		t.Fatalf("got UserID %q, want %q", sess.UserID, "user-123")
	}
}

func TestComputeSecretHash(t *testing.T) {
	t.Parallel()
	got := ComputeSecretHash("client-1", "secret-key", "user@example.com")
	if got == "" {
		t.Fatal("expected non-empty secret hash")
	}
	if got != ComputeSecretHash("client-1", "secret-key", "user@example.com") {
		t.Fatal("secret hash should be deterministic")
	}
	if got == ComputeSecretHash("client-1", "secret-key", "other@example.com") {
		t.Fatal("secret hash should vary per username")
	}
}

func TestFormatMetadataAttributeValue(t *testing.T) {
	t.Parallel()
	if got := formatMetadataAttributeValue([]string{"t1", "t2"}); got != `["t1","t2"]` {
		t.Fatalf("got %q, want JSON array", got)
	}
	if got := formatMetadataAttributeValue([]string{}); got != "[]" {
		t.Fatalf("got %q, want []", got)
	}
	if got := formatMetadataAttributeValue(nil); got != "" {
		t.Fatalf("got %q, want empty", got)
	}
}

func TestGenerateTempPasswordPolicy(t *testing.T) {
	t.Parallel()
	pwd := generateTempPassword()
	if len(pwd) < 12 {
		t.Fatalf("expected >= 12 chars, got %d (%q)", len(pwd), pwd)
	}
	var hasUpper, hasLower, hasDigit, hasSym bool
	for _, r := range pwd {
		switch {
		case r >= 'A' && r <= 'Z':
			hasUpper = true
		case r >= 'a' && r <= 'z':
			hasLower = true
		case r >= '0' && r <= '9':
			hasDigit = true
		case strings.ContainsRune("!@#$%&*", r):
			hasSym = true
		}
	}
	if !hasUpper || !hasLower || !hasDigit || !hasSym {
		t.Fatalf("password %q missed required character classes", pwd)
	}

	// Verifica também JSON válido em slice vazia
	var parsed []string
	if err := json.Unmarshal([]byte(formatMetadataAttributeValue([]string{"a"})), &parsed); err != nil || len(parsed) != 1 || parsed[0] != "a" {
		t.Fatalf("unexpected slice unmarshal: %v %v", parsed, err)
	}
}

func TestCognitoAttributeName(t *testing.T) {
	t.Parallel()
	cases := map[string]string{
		"name":               "name",
		"email":              "email",
		"tenant_id":          "custom:tenant_id",
		"account_id":         "custom:account_id",
		"functional_role":    "custom:functional_role",
		"base_role":          "custom:base_role",
		"permission":         "custom:permission",
		"avatar_url":         "custom:avatar_url",
		"partner_tenant_ids": "custom:partner_tenant_ids",
	}
	for input, want := range cases {
		if got := cognitoAttributeName(input); got != want {
			t.Errorf("cognitoAttributeName(%q) = %q, want %q", input, got, want)
		}
	}
}

type fakeCognitoAPI struct {
	users              map[string]*cognitoidentityprovider.AdminGetUserOutput
	setPasswordCalls   []string
	updatedAttrs       map[string]map[string]string
	globalSignOutCalls []string
	initiateClients    []string
	createdUsers       []string
	lastCreateInput    *cognitoidentityprovider.AdminCreateUserInput
	signUpCalls        int
	nextInitiateOut    *cognitoidentityprovider.InitiateAuthOutput
	associatedSecret   string
	verifyTOTPCode     string
	totpEnabledCalls   []bool
	challengeCodes     []string
}

func (f *fakeCognitoAPI) SignUp(context.Context, *cognitoidentityprovider.SignUpInput, ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.SignUpOutput, error) {
	f.signUpCalls++
	return &cognitoidentityprovider.SignUpOutput{}, nil
}
func (f *fakeCognitoAPI) AdminConfirmSignUp(context.Context, *cognitoidentityprovider.AdminConfirmSignUpInput, ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.AdminConfirmSignUpOutput, error) {
	return &cognitoidentityprovider.AdminConfirmSignUpOutput{}, nil
}
func (f *fakeCognitoAPI) AdminCreateUser(_ context.Context, in *cognitoidentityprovider.AdminCreateUserInput, _ ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.AdminCreateUserOutput, error) {
	f.lastCreateInput = in
	f.createdUsers = append(f.createdUsers, aws.ToString(in.Username))
	if f.users == nil {
		f.users = map[string]*cognitoidentityprovider.AdminGetUserOutput{}
	}
	sub := "cognito-portal-user-1"
	emailVerified := "true"
	attrs := []types.AttributeType{
		{Name: aws.String("sub"), Value: aws.String(sub)},
		{Name: aws.String("email"), Value: aws.String(aws.ToString(in.Username))},
	}
	for _, attr := range in.UserAttributes {
		name := aws.ToString(attr.Name)
		if name == "email_verified" {
			emailVerified = aws.ToString(attr.Value)
			continue
		}
		if name == "sub" || name == "email" {
			continue
		}
		attrs = append(attrs, attr)
	}
	attrs = append(attrs, types.AttributeType{Name: aws.String("email_verified"), Value: aws.String(emailVerified)})
	f.users[aws.ToString(in.Username)] = &cognitoidentityprovider.AdminGetUserOutput{
		Username:       aws.String(sub),
		Enabled:        true,
		UserAttributes: attrs,
	}
	return &cognitoidentityprovider.AdminCreateUserOutput{
		User: &types.UserType{Username: aws.String(sub)},
	}, nil
}
func (f *fakeCognitoAPI) AdminGetUser(_ context.Context, in *cognitoidentityprovider.AdminGetUserInput, _ ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.AdminGetUserOutput, error) {
	u, ok := f.users[aws.ToString(in.Username)]
	if !ok {
		return nil, &types.UserNotFoundException{Message: aws.String("not found")}
	}
	return u, nil
}
func (f *fakeCognitoAPI) AdminDeleteUser(context.Context, *cognitoidentityprovider.AdminDeleteUserInput, ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.AdminDeleteUserOutput, error) {
	return &cognitoidentityprovider.AdminDeleteUserOutput{}, nil
}
func (f *fakeCognitoAPI) AdminUpdateUserAttributes(_ context.Context, in *cognitoidentityprovider.AdminUpdateUserAttributesInput, _ ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.AdminUpdateUserAttributesOutput, error) {
	if f.updatedAttrs == nil {
		f.updatedAttrs = map[string]map[string]string{}
	}
	u := aws.ToString(in.Username)
	if f.updatedAttrs[u] == nil {
		f.updatedAttrs[u] = map[string]string{}
	}
	for _, a := range in.UserAttributes {
		f.updatedAttrs[u][aws.ToString(a.Name)] = aws.ToString(a.Value)
	}
	return &cognitoidentityprovider.AdminUpdateUserAttributesOutput{}, nil
}
func (f *fakeCognitoAPI) AdminSetUserPassword(_ context.Context, in *cognitoidentityprovider.AdminSetUserPasswordInput, _ ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.AdminSetUserPasswordOutput, error) {
	f.setPasswordCalls = append(f.setPasswordCalls, aws.ToString(in.Username)+":"+aws.ToString(in.Password))
	return &cognitoidentityprovider.AdminSetUserPasswordOutput{}, nil
}
func (f *fakeCognitoAPI) AdminUserGlobalSignOut(_ context.Context, in *cognitoidentityprovider.AdminUserGlobalSignOutInput, _ ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.AdminUserGlobalSignOutOutput, error) {
	f.globalSignOutCalls = append(f.globalSignOutCalls, aws.ToString(in.Username))
	return &cognitoidentityprovider.AdminUserGlobalSignOutOutput{}, nil
}
func (f *fakeCognitoAPI) InitiateAuth(_ context.Context, in *cognitoidentityprovider.InitiateAuthInput, _ ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.InitiateAuthOutput, error) {
	f.initiateClients = append(f.initiateClients, aws.ToString(in.ClientId))
	if f.nextInitiateOut != nil {
		out := f.nextInitiateOut
		f.nextInitiateOut = nil
		return out, nil
	}
	payload := base64.RawURLEncoding.EncodeToString([]byte(`{"sub":"cognito-portal-user-1"}`))
	jwtToken := "eyJhbGciOiJSUzI1NiJ9." + payload + ".sig"
	return &cognitoidentityprovider.InitiateAuthOutput{
		AuthenticationResult: &types.AuthenticationResultType{
			AccessToken: aws.String(jwtToken),
		},
	}, nil
}
func (f *fakeCognitoAPI) RespondToAuthChallenge(_ context.Context, in *cognitoidentityprovider.RespondToAuthChallengeInput, _ ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.RespondToAuthChallengeOutput, error) {
	code := in.ChallengeResponses["SOFTWARE_TOKEN_MFA_CODE"]
	f.challengeCodes = append(f.challengeCodes, code)
	if f.verifyTOTPCode != "" && code != f.verifyTOTPCode {
		return nil, &types.CodeMismatchException{Message: aws.String("invalid code")}
	}
	payload := base64.RawURLEncoding.EncodeToString([]byte(`{"sub":"uuid-sub-totp-1"}`))
	jwtToken := "eyJhbGciOiJSUzI1NiJ9." + payload + ".sig"
	return &cognitoidentityprovider.RespondToAuthChallengeOutput{
		AuthenticationResult: &types.AuthenticationResultType{
			AccessToken:  aws.String(jwtToken),
			RefreshToken: aws.String("rt-totp-1"),
			IdToken:      aws.String(jwtToken),
		},
	}, nil
}
func (f *fakeCognitoAPI) AssociateSoftwareToken(_ context.Context, _ *cognitoidentityprovider.AssociateSoftwareTokenInput, _ ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.AssociateSoftwareTokenOutput, error) {
	secret := f.associatedSecret
	if secret == "" {
		secret = "JBSWY3DPEHPK3PXP"
	}
	return &cognitoidentityprovider.AssociateSoftwareTokenOutput{
		SecretCode: aws.String(secret),
		Session:    aws.String("totp-setup-sess-1"),
	}, nil
}
func (f *fakeCognitoAPI) VerifySoftwareToken(_ context.Context, in *cognitoidentityprovider.VerifySoftwareTokenInput, _ ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.VerifySoftwareTokenOutput, error) {
	if f.verifyTOTPCode != "" && aws.ToString(in.UserCode) != f.verifyTOTPCode {
		return &cognitoidentityprovider.VerifySoftwareTokenOutput{
			Status: types.VerifySoftwareTokenResponseTypeError,
		}, nil
	}
	return &cognitoidentityprovider.VerifySoftwareTokenOutput{
		Status:  types.VerifySoftwareTokenResponseTypeSuccess,
		Session: aws.String("totp-verified-sess-1"),
	}, nil
}
func (f *fakeCognitoAPI) AdminSetUserMFAPreference(_ context.Context, in *cognitoidentityprovider.AdminSetUserMFAPreferenceInput, _ ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.AdminSetUserMFAPreferenceOutput, error) {
	if in.SoftwareTokenMfaSettings != nil {
		f.totpEnabledCalls = append(f.totpEnabledCalls, in.SoftwareTokenMfaSettings.Enabled)
	}
	return &cognitoidentityprovider.AdminSetUserMFAPreferenceOutput{}, nil
}
func (f *fakeCognitoAPI) AdminInitiateAuth(_ context.Context, in *cognitoidentityprovider.AdminInitiateAuthInput, _ ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.AdminInitiateAuthOutput, error) {
	return &cognitoidentityprovider.AdminInitiateAuthOutput{
		ChallengeName: types.ChallengeNameTypeCustomChallenge,
		Session:       aws.String("sess-1"),
		ChallengeParameters: map[string]string{
			"USERNAME": in.AuthParameters["USERNAME"],
		},
	}, nil
}
func (f *fakeCognitoAPI) AdminRespondToAuthChallenge(_ context.Context, in *cognitoidentityprovider.AdminRespondToAuthChallengeInput, _ ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.AdminRespondToAuthChallengeOutput, error) {
	if ans := in.ChallengeResponses["ANSWER"]; !strings.Contains(ans, ".") {
		return nil, errors.New("bad challenge answer")
	}
	payload := base64.RawURLEncoding.EncodeToString([]byte(`{"sub":"cognito-portal-user-1"}`))
	jwtToken := "eyJhbGciOiJSUzI1NiJ9." + payload + ".sig"
	return &cognitoidentityprovider.AdminRespondToAuthChallengeOutput{
		AuthenticationResult: &types.AuthenticationResultType{
			AccessToken:  aws.String(jwtToken),
			RefreshToken: aws.String("rt-portal-cognito-1"),
			IdToken:      aws.String(jwtToken),
		},
	}, nil
}
func (f *fakeCognitoAPI) GlobalSignOut(context.Context, *cognitoidentityprovider.GlobalSignOutInput, ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.GlobalSignOutOutput, error) {
	return &cognitoidentityprovider.GlobalSignOutOutput{}, nil
}
func (f *fakeCognitoAPI) GetUser(context.Context, *cognitoidentityprovider.GetUserInput, ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.GetUserOutput, error) {
	return &cognitoidentityprovider.GetUserOutput{}, nil
}

type fakeMemoryStore struct {
	vals map[string]string
}

func (s *fakeMemoryStore) Set(_ context.Context, key string, value interface{}, _ time.Duration) error {
	if s.vals == nil {
		s.vals = map[string]string{}
	}
	s.vals[key], _ = value.(string)
	return nil
}
func (s *fakeMemoryStore) Get(_ context.Context, key string) (string, error) {
	v, ok := s.vals[key]
	if !ok {
		return "", errors.New("not found")
	}
	return v, nil
}
func (s *fakeMemoryStore) Delete(_ context.Context, keys ...string) error {
	for _, k := range keys {
		delete(s.vals, k)
	}
	return nil
}

func TestCognitoRecoveryTokenLifecycleAndSingleUse(t *testing.T) {
	t.Parallel()
	api := &fakeCognitoAPI{
		users: map[string]*cognitoidentityprovider.AdminGetUserOutput{
			"user@example.com": {
				Username: aws.String("uuid-sub-1"),
				Enabled:  true,
				UserAttributes: []types.AttributeType{
					{Name: aws.String("sub"), Value: aws.String("uuid-sub-1")},
					{Name: aws.String("email_verified"), Value: aws.String("false")},
				},
			},
		},
	}
	store := &fakeMemoryStore{}
	client := (&AuthClient{
		cip:         api,
		userPoolID:  "pool-1",
		clientID:    "app-client-1",
		recoveryTTL: time.Hour,
	}).WithRedis(store)

	verified, err := client.IsEmailVerified(context.Background(), "user@example.com")
	if err != nil || verified {
		t.Fatalf("expected unverified user, got verified=%v err=%v", verified, err)
	}

	token, err := client.GenerateRecoveryTokenHash(context.Background(), "  USER@Example.com ")
	if err != nil || token == "" || strings.Contains(token, "user@example.com") {
		t.Fatalf("expected opaque recovery token, got token=%q err=%v", token, err)
	}

	userID, email, err := client.ResetPasswordByRecoveryToken(context.Background(), token, "NovaSenha123!")
	if err != nil || userID != "uuid-sub-1" || email != "user@example.com" {
		t.Fatalf("ResetPasswordByRecoveryToken failed: userID=%q email=%q err=%v", userID, email, err)
	}
	if api.updatedAttrs["uuid-sub-1"]["email_verified"] != "true" {
		t.Fatalf("expected email_verified=true after reset, attrs=%v", api.updatedAttrs)
	}
	if len(api.globalSignOutCalls) != 1 || api.globalSignOutCalls[0] != "uuid-sub-1" {
		t.Fatalf("expected AdminUserGlobalSignOut, got %v", api.globalSignOutCalls)
	}
	if _, _, replayErr := client.ResetPasswordByRecoveryToken(context.Background(), token, "OutraSenha123!"); replayErr == nil {
		t.Fatal("expected recovery token to be single-use")
	}
}

func TestCognitoPortalOTPIssueAndServerRefreshRouting(t *testing.T) {
	t.Parallel()
	api := &fakeCognitoAPI{}
	store := &fakeMemoryStore{}
	client := (&AuthClient{
		cip:                api,
		userPoolID:         "pool-1",
		clientID:           "public-client",
		serverClientID:     "server-client",
		serverClientSecret: "server-secret",
		otpBridgeSecret:    "bridge-secret-123",
	}).WithRedis(store)

	sess, err := client.IssueSessionForVerifiedOTP(context.Background(), "Cliente@Example.com")
	if err != nil {
		t.Fatalf("IssueSessionForVerifiedOTP: %v", err)
	}
	if len(api.createdUsers) != 1 || api.createdUsers[0] != "cliente@example.com" {
		t.Fatalf("expected portal user auto-created in Cognito, got %v", api.createdUsers)
	}
	if sess.RefreshToken != "rt-portal-cognito-1" {
		t.Fatalf("unexpected refresh token %q", sess.RefreshToken)
	}

	refreshed, err := client.RefreshToken(context.Background(), "rt-portal-cognito-1")
	if err != nil {
		t.Fatalf("RefreshToken for serverClient OTP session failed: %v", err)
	}
	if len(api.initiateClients) != 1 || api.initiateClients[0] != "server-client" {
		t.Fatalf("expected refresh to route to server-client, got %v", api.initiateClients)
	}
	if refreshed.UserID != "cognito-portal-user-1" {
		t.Fatalf("unexpected sub %q", refreshed.UserID)
	}
}

func TestSignOTPBridgeAnswerFormat(t *testing.T) {
	t.Parallel()
	ans := SignOTPBridgeAnswer("my-secret", "u-1", 1700000000)
	parts := strings.SplitN(ans, ".", 2)
	if len(parts) != 2 || parts[0] != "1700000000" {
		t.Fatalf("unexpected bridge answer format: %q", ans)
	}
	mac := hmac.New(sha256.New, []byte("my-secret"))
	mac.Write([]byte("u-1:1700000000"))
	wantSig := hex.EncodeToString(mac.Sum(nil))
	if parts[1] != wantSig {
		t.Fatalf("got sig %q, want %q", parts[1], wantSig)
	}
}

func TestCognitoSignInTOTPChallengeAndSetup(t *testing.T) {
	t.Parallel()
	api := &fakeCognitoAPI{
		users: map[string]*cognitoidentityprovider.AdminGetUserOutput{
			"mfa@example.com": {
				Username: aws.String("uuid-sub-totp-1"),
				Enabled:  true,
				UserAttributes: []types.AttributeType{
					{Name: aws.String("sub"), Value: aws.String("uuid-sub-totp-1")},
					{Name: aws.String("email_verified"), Value: aws.String("true")},
				},
				PreferredMfaSetting: aws.String("SOFTWARE_TOKEN_MFA"),
				UserMFASettingList:  []string{"SOFTWARE_TOKEN_MFA"},
			},
		},
		verifyTOTPCode: "123456",
		nextInitiateOut: &cognitoidentityprovider.InitiateAuthOutput{
			ChallengeName: types.ChallengeNameTypeSoftwareTokenMfa,
			Session:       aws.String("cognito-mfa-sess-1"),
		},
	}
	client := &AuthClient{
		cip:        api,
		userPoolID: "pool-1",
		clientID:   "app-client-1",
	}

	st, err := client.GetUserAuthState(context.Background(), "mfa@example.com")
	if err != nil || !st.Exists || !st.EmailVerified || st.PreferredMFASetting != "SOFTWARE_TOKEN_MFA" {
		t.Fatalf("unexpected GetUserAuthState: %+v err=%v", st, err)
	}

	sess, err := client.SignInWithPassword(context.Background(), "mfa@example.com", "StrongPass!1")
	if err != nil {
		t.Fatalf("SignInWithPassword challenge error: %v", err)
	}
	if sess.ChallengeName != string(types.ChallengeNameTypeSoftwareTokenMfa) || sess.ChallengeSession != "cognito-mfa-sess-1" {
		t.Fatalf("expected SOFTWARE_TOKEN_MFA challenge, got %+v", sess)
	}

	if _, err := client.RespondToSoftwareTokenChallenge(context.Background(), sess.ChallengeSession, "mfa@example.com", "000000"); !errors.Is(err, auth.ErrInvalidMFACode) {
		t.Fatalf("expected ErrInvalidMFACode on mismatch, got %v", err)
	}
	completed, err := client.RespondToSoftwareTokenChallenge(context.Background(), sess.ChallengeSession, "mfa@example.com", "123456")
	if err != nil || completed.UserID != "uuid-sub-totp-1" || completed.RefreshToken != "rt-totp-1" {
		t.Fatalf("expected valid TOTP completion, got %+v err=%v", completed, err)
	}

	secret, nextSess, err := client.AssociateSoftwareToken(context.Background(), "at-1", "")
	if err != nil || secret != "JBSWY3DPEHPK3PXP" || nextSess != "totp-setup-sess-1" {
		t.Fatalf("unexpected AssociateSoftwareToken: secret=%q nextSess=%q err=%v", secret, nextSess, err)
	}
	if _, err := client.VerifySoftwareToken(context.Background(), "", nextSess, "123456", "iPhone"); err != nil {
		t.Fatalf("VerifySoftwareToken failed: %v", err)
	}
	if err := client.SetUserTOTPMFA(context.Background(), "mfa@example.com", true); err != nil {
		t.Fatalf("SetUserTOTPMFA failed: %v", err)
	}
	if len(api.totpEnabledCalls) != 1 || !api.totpEnabledCalls[0] {
		t.Fatalf("expected AdminSetUserMFAPreference(true), got %v", api.totpEnabledCalls)
	}

	sub, err := client.ActivateUserWithPassword(context.Background(), "novo-cliente@example.com", "StrongPass!1")
	if err != nil || sub == "" {
		t.Fatalf("ActivateUserWithPassword create failed: sub=%q err=%v", sub, err)
	}
	sub2, err := client.ActivateUserWithPassword(context.Background(), "mfa@example.com", "StrongPass!2")
	if err != nil || sub2 != "uuid-sub-totp-1" {
		t.Fatalf("ActivateUserWithPassword existing failed: sub=%q err=%v", sub2, err)
	}
}

func TestCognitoSignUpUsesAdminCreateUserSuppressAndFalseVerified(t *testing.T) {
	t.Parallel()
	api := &fakeCognitoAPI{}
	client := &AuthClient{
		cip:        api,
		userPoolID: "pool-1",
		clientID:   "app-client-1",
	}

	sess, err := client.SignUp(context.Background(), "  Novo@Example.COM ", "StrongPass!1")
	if err != nil {
		t.Fatalf("SignUp failed: %v", err)
	}
	if sess == nil || sess.UserID != "cognito-portal-user-1" || sess.Email != "novo@example.com" {
		t.Fatalf("unexpected SignUp session: %+v", sess)
	}
	if api.signUpCalls != 0 {
		t.Fatalf("expected 0 cip.SignUp calls so Cognito never sends a duplicate code, got %d", api.signUpCalls)
	}
	if len(api.createdUsers) != 1 || api.createdUsers[0] != "novo@example.com" {
		t.Fatalf("expected AdminCreateUser for novo@example.com, got %v", api.createdUsers)
	}
	if api.lastCreateInput == nil || api.lastCreateInput.MessageAction != types.MessageActionTypeSuppress {
		t.Fatalf("expected MessageAction=SUPPRESS on AdminCreateUser, got %+v", api.lastCreateInput)
	}
	verified, err := client.IsEmailVerified(context.Background(), "novo@example.com")
	if err != nil || verified {
		t.Fatalf("expected newly signed-up Cognito user to have email_verified=false, got verified=%v err=%v", verified, err)
	}
	if len(api.setPasswordCalls) != 1 || api.setPasswordCalls[0] != "cognito-portal-user-1:StrongPass!1" {
		t.Fatalf("expected AdminSetUserPassword call, got %v", api.setPasswordCalls)
	}
	if len(api.initiateClients) != 1 || api.initiateClients[0] != "app-client-1" {
		t.Fatalf("expected InitiateAuth with public app client, got %v", api.initiateClients)
	}
}
