// Package cognito implementa a interface supabase.Client usando Amazon Cognito
// como backend de autenticação. Usado em produção AWS quando AUTH_PROVIDER=cognito.
//
// Mapeamento de campos:
//
//	GoTrue app_metadata.tenant_id        → Cognito custom:tenant_id
//	GoTrue app_metadata.role             → Cognito custom:role
//	GoTrue app_metadata.functional_role  → Cognito custom:functional_role
//	GoTrue app_metadata.account_id       → Cognito custom:account_id
package cognito

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"os"
	"reflect"
	"strconv"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	awsconfig "github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/service/cognitoidentityprovider"
	"github.com/aws/aws-sdk-go-v2/service/cognitoidentityprovider/types"

	"github.com/oginoino/toca-auth/internal/domain/auth"
	supabaseauth "github.com/oginoino/toca-auth/internal/infrastructure/supabase"
	"github.com/oginoino/toca/pkg/logger"
)

type cognitoAPI interface {
	SignUp(ctx context.Context, params *cognitoidentityprovider.SignUpInput, optFns ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.SignUpOutput, error)
	AdminConfirmSignUp(ctx context.Context, params *cognitoidentityprovider.AdminConfirmSignUpInput, optFns ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.AdminConfirmSignUpOutput, error)
	AdminCreateUser(ctx context.Context, params *cognitoidentityprovider.AdminCreateUserInput, optFns ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.AdminCreateUserOutput, error)
	AdminGetUser(ctx context.Context, params *cognitoidentityprovider.AdminGetUserInput, optFns ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.AdminGetUserOutput, error)
	AdminDeleteUser(ctx context.Context, params *cognitoidentityprovider.AdminDeleteUserInput, optFns ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.AdminDeleteUserOutput, error)
	AdminUpdateUserAttributes(ctx context.Context, params *cognitoidentityprovider.AdminUpdateUserAttributesInput, optFns ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.AdminUpdateUserAttributesOutput, error)
	AdminSetUserPassword(ctx context.Context, params *cognitoidentityprovider.AdminSetUserPasswordInput, optFns ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.AdminSetUserPasswordOutput, error)
	AdminUserGlobalSignOut(ctx context.Context, params *cognitoidentityprovider.AdminUserGlobalSignOutInput, optFns ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.AdminUserGlobalSignOutOutput, error)
	InitiateAuth(ctx context.Context, params *cognitoidentityprovider.InitiateAuthInput, optFns ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.InitiateAuthOutput, error)
	RespondToAuthChallenge(ctx context.Context, params *cognitoidentityprovider.RespondToAuthChallengeInput, optFns ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.RespondToAuthChallengeOutput, error)
	AdminInitiateAuth(ctx context.Context, params *cognitoidentityprovider.AdminInitiateAuthInput, optFns ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.AdminInitiateAuthOutput, error)
	AdminRespondToAuthChallenge(ctx context.Context, params *cognitoidentityprovider.AdminRespondToAuthChallengeInput, optFns ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.AdminRespondToAuthChallengeOutput, error)
	AssociateSoftwareToken(ctx context.Context, params *cognitoidentityprovider.AssociateSoftwareTokenInput, optFns ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.AssociateSoftwareTokenOutput, error)
	VerifySoftwareToken(ctx context.Context, params *cognitoidentityprovider.VerifySoftwareTokenInput, optFns ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.VerifySoftwareTokenOutput, error)
	AdminSetUserMFAPreference(ctx context.Context, params *cognitoidentityprovider.AdminSetUserMFAPreferenceInput, optFns ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.AdminSetUserMFAPreferenceOutput, error)
	GlobalSignOut(ctx context.Context, params *cognitoidentityprovider.GlobalSignOutInput, optFns ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.GlobalSignOutOutput, error)
	GetUser(ctx context.Context, params *cognitoidentityprovider.GetUserInput, optFns ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.GetUserOutput, error)
}

// UserAuthState representa o estado real do usuário no User Pool Cognito.
type UserAuthState struct {
	Exists              bool
	CognitoUsername     string
	Sub                 string
	EmailVerified       bool
	Enabled             bool
	PreferredMFASetting string
	MFAOptions          []string
}

type tokenStore interface {
	Set(ctx context.Context, key string, value interface{}, ttl time.Duration) error
	Get(ctx context.Context, key string) (string, error)
	Delete(ctx context.Context, keys ...string) error
}

type tokenGetDelStore interface {
	GetDel(ctx context.Context, key string) (string, error)
}

const (
	defaultRecoveryTokenTTL = 60 * time.Minute
	cognitoRefreshMapTTL    = 31 * 24 * time.Hour
	recoveryRedisPrefix     = "auth:pwd_reset:"
	refreshUserRedisPrefix  = "auth:cognito_rt:"
)

// AuthClient implementa supabaseauth.Client usando Cognito.
type AuthClient struct {
	cip                cognitoAPI
	userPoolID         string
	clientID           string
	clientSecret       string // vazio se usando public client
	serverClientID     string // server-side client com secret (CUSTOM_AUTH para Portal OTP)
	serverClientSecret string
	otpBridgeSecret    string
	store              tokenStore
	recoveryTTL        time.Duration
}

// NewAuthClientFromEnv cria um AuthClient lendo as variáveis de ambiente:
//
//	COGNITO_USER_POOL_ID        — ID do User Pool (obrigatório)
//	COGNITO_CLIENT_ID           — ID do App Client público (obrigatório)
//	COGNITO_REGION              — região AWS (opcional; usa AWS_REGION como fallback)
//	COGNITO_CLIENT_SECRET       — secret do App Client (opcional)
//	COGNITO_SERVER_CLIENT_ID    — ID do App Client server-side (opcional; CUSTOM_AUTH OTP)
//	COGNITO_SERVER_CLIENT_SECRET — secret do App Client server-side (opcional)
//	COGNITO_OTP_BRIDGE_SECRET   — segredo HMAC compartilhado com Lambda CUSTOM_AUTH
func NewAuthClientFromEnv(ctx context.Context) (*AuthClient, error) {
	poolID := strings.TrimSpace(os.Getenv("COGNITO_USER_POOL_ID"))
	clientID := strings.TrimSpace(os.Getenv("COGNITO_CLIENT_ID"))
	region := strings.TrimSpace(os.Getenv("COGNITO_REGION"))
	if region == "" {
		region = strings.TrimSpace(os.Getenv("AWS_REGION"))
	}
	if region == "" {
		region = "us-east-1"
	}
	clientSecret := strings.TrimSpace(os.Getenv("COGNITO_CLIENT_SECRET"))
	serverClientID := strings.TrimSpace(os.Getenv("COGNITO_SERVER_CLIENT_ID"))
	serverClientSecret := strings.TrimSpace(os.Getenv("COGNITO_SERVER_CLIENT_SECRET"))
	otpBridgeSecret := strings.TrimSpace(os.Getenv("COGNITO_OTP_BRIDGE_SECRET"))

	if poolID == "" || clientID == "" {
		return nil, fmt.Errorf("COGNITO_USER_POOL_ID e COGNITO_CLIENT_ID são obrigatórios")
	}

	cfg, err := awsconfig.LoadDefaultConfig(ctx, awsconfig.WithRegion(region))
	if err != nil {
		return nil, fmt.Errorf("carregar config AWS: %w", err)
	}

	ttlMinutes := 60
	if raw := strings.TrimSpace(os.Getenv("PASSWORD_RESET_TTL_MINUTES")); raw != "" {
		if parsed, convErr := strconv.Atoi(raw); convErr == nil && parsed > 0 {
			ttlMinutes = parsed
		}
	}

	return &AuthClient{
		cip:                cognitoidentityprovider.NewFromConfig(cfg),
		userPoolID:         poolID,
		clientID:           clientID,
		clientSecret:       clientSecret,
		serverClientID:     serverClientID,
		serverClientSecret: serverClientSecret,
		otpBridgeSecret:    otpBridgeSecret,
		recoveryTTL:        time.Duration(ttlMinutes) * time.Minute,
	}, nil
}

// WithRedis associa uma store Redis para tokens single-use de recuperação de
// senha e mapeamento de refresh token do Portal Client OTP.
func (c *AuthClient) WithRedis(store tokenStore) *AuthClient {
	if store != nil {
		if v := reflect.ValueOf(store); v.Kind() == reflect.Pointer && v.IsNil() {
			store = nil
		}
	}
	c.store = store
	return c
}

func normalizeEmail(email string) string {
	return strings.ToLower(strings.TrimSpace(email))
}

func sha256Hex(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

// ─── SignUp ───────────────────────────────────────────────────────────────────

func (c *AuthClient) SignUp(ctx context.Context, email, password string) (*supabaseauth.Session, error) {
	email = normalizeEmail(email)
	if email == "" || strings.TrimSpace(password) == "" {
		return nil, auth.ErrSignUpFailed
	}
	if st, err := c.GetUserAuthState(ctx, email); err != nil {
		return nil, err
	} else if st.Exists {
		return nil, auth.ErrEmailAlreadyExists
	}

	// Criar via AdminCreateUser com MessageAction=SUPPRESS para impedir o envio
	// paralelo do e-mail padrão do Cognito (no-reply@verificationemail.com); toda
	// confirmação de e-mail usa código único via Redis + Resend (email_verified="false").
	created, err := c.cip.AdminCreateUser(ctx, &cognitoidentityprovider.AdminCreateUserInput{
		UserPoolId:    aws.String(c.userPoolID),
		Username:      aws.String(email),
		MessageAction: types.MessageActionTypeSuppress,
		UserAttributes: []types.AttributeType{
			{Name: aws.String("email"), Value: aws.String(email)},
			{Name: aws.String("email_verified"), Value: aws.String("false")},
		},
	})
	if err != nil {
		var existsErr *types.UsernameExistsException
		if errors.As(err, &existsErr) {
			return nil, auth.ErrEmailAlreadyExists
		}
		return nil, fmt.Errorf("cognito sign up: %w", err)
	}

	cognitoUsername := email
	if created.User != nil && aws.ToString(created.User.Username) != "" {
		cognitoUsername = aws.ToString(created.User.Username)
	}

	if err := c.UpdateUserPassword(ctx, cognitoUsername, password); err != nil {
		_, delErr := c.cip.AdminDeleteUser(ctx, &cognitoidentityprovider.AdminDeleteUserInput{
			UserPoolId: aws.String(c.userPoolID),
			Username:   aws.String(cognitoUsername),
		})
		if delErr != nil {
			logger.FromContext(ctx).WarnContext(ctx, "cognito rollback falhou após set password error",
				"email", email, "error", delErr)
		}
		return nil, auth.ErrSignUpFailed
	}

	sess, err := c.SignInWithPassword(ctx, email, password)
	if err != nil {
		_, delErr := c.cip.AdminDeleteUser(ctx, &cognitoidentityprovider.AdminDeleteUserInput{
			UserPoolId: aws.String(c.userPoolID),
			Username:   aws.String(cognitoUsername),
		})
		if delErr != nil {
			logger.FromContext(ctx).WarnContext(ctx, "cognito rollback falhou após sign-in error",
				"email", email, "error", delErr)
		}
		return nil, err
	}
	return sess, nil
}

// ─── SignInWithPassword ───────────────────────────────────────────────────────

func (c *AuthClient) SignInWithPassword(ctx context.Context, email, password string) (*supabaseauth.Session, error) {
	email = normalizeEmail(email)
	params := map[string]string{
		"USERNAME": email,
		"PASSWORD": password,
	}
	if sh := c.secretHash(email); sh != nil {
		params["SECRET_HASH"] = *sh
	}
	out, err := c.cip.InitiateAuth(ctx, &cognitoidentityprovider.InitiateAuthInput{
		AuthFlow:       types.AuthFlowTypeUserPasswordAuth,
		ClientId:       aws.String(c.clientID),
		AuthParameters: params,
	})
	if err != nil {
		return nil, mapAuthError(err)
	}
	if out.AuthenticationResult == nil && out.ChallengeName != "" {
		return &supabaseauth.Session{
			Email:            email,
			ChallengeName:    string(out.ChallengeName),
			ChallengeSession: aws.ToString(out.Session),
			ChallengeParams:  out.ChallengeParameters,
		}, nil
	}
	return authResultToSession(out.AuthenticationResult, email)
}

// ─── RefreshToken ─────────────────────────────────────────────────────────────

func (c *AuthClient) RefreshToken(ctx context.Context, refreshToken string) (*supabaseauth.Session, error) {
	clientID := c.clientID
	params := map[string]string{
		"REFRESH_TOKEN": refreshToken,
	}

	if c.store != nil && c.serverClientID != "" && c.serverClientSecret != "" {
		if cognitoUser, err := c.store.Get(ctx, refreshUserRedisPrefix+sha256Hex(refreshToken)); err == nil && strings.TrimSpace(cognitoUser) != "" {
			clientID = c.serverClientID
			params["SECRET_HASH"] = ComputeSecretHash(c.serverClientID, c.serverClientSecret, strings.TrimSpace(cognitoUser))
		}
	}

	out, err := c.cip.InitiateAuth(ctx, &cognitoidentityprovider.InitiateAuthInput{
		AuthFlow:       types.AuthFlowTypeRefreshTokenAuth,
		ClientId:       aws.String(clientID),
		AuthParameters: params,
	})
	if err != nil {
		return nil, mapAuthError(err)
	}
	sess, err := authResultToSession(out.AuthenticationResult, "")
	if err != nil {
		return nil, err
	}
	// Cognito não devolve novo refresh token; manter o original
	if sess.RefreshToken == "" {
		sess.RefreshToken = refreshToken
	}
	return sess, nil
}

// ─── Logout ──────────────────────────────────────────────────────────────────

func (c *AuthClient) Logout(ctx context.Context, accessToken string) error {
	_, err := c.cip.GlobalSignOut(ctx, &cognitoidentityprovider.GlobalSignOutInput{
		AccessToken: aws.String(accessToken),
	})
	if err != nil {
		return fmt.Errorf("cognito logout: %w", err)
	}
	return nil
}

// LogoutAll invalida todas as sessões do usuário via API admin.
func (c *AuthClient) LogoutAll(ctx context.Context, accessToken string) error {
	// Primeiro obtemos o username a partir do access token
	out, err := c.cip.GetUser(ctx, &cognitoidentityprovider.GetUserInput{
		AccessToken: aws.String(accessToken),
	})
	if err != nil {
		return fmt.Errorf("cognito get user para logout-all: %w", err)
	}
	_, err = c.cip.AdminUserGlobalSignOut(ctx, &cognitoidentityprovider.AdminUserGlobalSignOutInput{
		UserPoolId: aws.String(c.userPoolID),
		Username:   out.Username,
	})
	if err != nil {
		return fmt.Errorf("cognito logout-all: %w", err)
	}
	return nil
}

type cognitoTokenRevoker interface {
	RevokeToken(ctx context.Context, params *cognitoidentityprovider.RevokeTokenInput, optFns ...func(*cognitoidentityprovider.Options)) (*cognitoidentityprovider.RevokeTokenOutput, error)
}

// RevokeRefreshToken revoga apenas o refresh token fornecido (sem GlobalSignOut),
// preservando sessões independentes do CRM em caso de logout no Portal.
func (c *AuthClient) RevokeRefreshToken(ctx context.Context, refreshToken string) error {
	token := strings.TrimSpace(refreshToken)
	if token == "" {
		return nil
	}
	revoker, ok := c.cip.(cognitoTokenRevoker)
	if !ok {
		return nil
	}
	tryClient := func(clientID, secret string) error {
		if clientID == "" {
			return nil
		}
		in := &cognitoidentityprovider.RevokeTokenInput{
			ClientId: aws.String(clientID),
			Token:    aws.String(token),
		}
		if secret != "" {
			in.ClientSecret = aws.String(secret)
		}
		_, err := revoker.RevokeToken(ctx, in)
		return err
	}
	if c.serverClientID != "" {
		if err := tryClient(c.serverClientID, c.serverClientSecret); err == nil {
			return nil
		}
	}
	return tryClient(c.clientID, c.clientSecret)
}

// ─── OTP & Email Verification ─────────────────────────────────────────────────

// GenerateEmailOTP é mantido apenas para satisfazer supabaseauth.Client; no
// Cognito os fluxos OTP e verificação de e-mail geram código via Redis + Resend.
func (c *AuthClient) GenerateEmailOTP(_ context.Context, _ string) (string, error) {
	return "", errors.New("cognito OTP must use Redis + Resend service flow")
}

// SendOTP não deve invocar Cognito ForgotPassword para evitar sobrecarga no
// remetente padrão e conflito com recuperação de senha.
func (c *AuthClient) SendOTP(_ context.Context, _, _, _ string, _ bool) error {
	return errors.New("cognito OTP must use Redis + Resend service flow")
}

// VerifyOTP não deve chamar ConfirmForgotPassword (sobrescreveria a senha).
func (c *AuthClient) VerifyOTP(_ context.Context, _, _, _, _ string) (*supabaseauth.Session, error) {
	return nil, errors.New("cognito OTP verification must use IssueSessionForVerifiedOTP")
}

// IsEmailVerified consulta o atributo email_verified do usuário no Cognito.
func (c *AuthClient) IsEmailVerified(ctx context.Context, identifier string) (bool, error) {
	identifier = strings.TrimSpace(identifier)
	if identifier == "" {
		return false, errors.New("identificador obrigatório")
	}
	out, err := c.cip.AdminGetUser(ctx, &cognitoidentityprovider.AdminGetUserInput{
		UserPoolId: aws.String(c.userPoolID),
		Username:   aws.String(identifier),
	})
	if err != nil {
		return false, mapAuthError(err)
	}
	for _, attr := range out.UserAttributes {
		if aws.ToString(attr.Name) == "email_verified" {
			return strings.EqualFold(aws.ToString(attr.Value), "true"), nil
		}
	}
	return false, nil
}

// MarkEmailVerified marca email_verified=true no usuário Cognito.
func (c *AuthClient) MarkEmailVerified(ctx context.Context, identifier string) error {
	identifier = strings.TrimSpace(identifier)
	if identifier == "" {
		return errors.New("identificador obrigatório")
	}
	_, err := c.cip.AdminUpdateUserAttributes(ctx, &cognitoidentityprovider.AdminUpdateUserAttributesInput{
		UserPoolId: aws.String(c.userPoolID),
		Username:   aws.String(identifier),
		UserAttributes: []types.AttributeType{
			{Name: aws.String("email_verified"), Value: aws.String("true")},
		},
	})
	if err != nil {
		return fmt.Errorf("cognito mark email verified: %w", err)
	}
	return nil
}

// GetUserAuthState consulta estado completo (existência, email_verified, MFA) fail-closed.
func (c *AuthClient) GetUserAuthState(ctx context.Context, identifier string) (*UserAuthState, error) {
	identifier = strings.TrimSpace(identifier)
	if identifier == "" {
		return nil, errors.New("identificador obrigatório")
	}
	out, err := c.cip.AdminGetUser(ctx, &cognitoidentityprovider.AdminGetUserInput{
		UserPoolId: aws.String(c.userPoolID),
		Username:   aws.String(identifier),
	})
	if err != nil {
		var notFound *types.UserNotFoundException
		if errors.As(err, &notFound) {
			return &UserAuthState{Exists: false}, nil
		}
		return nil, mapAuthError(err)
	}
	state := &UserAuthState{
		Exists:              true,
		CognitoUsername:     aws.ToString(out.Username),
		Enabled:             out.Enabled,
		PreferredMFASetting: aws.ToString(out.PreferredMfaSetting),
		MFAOptions:          append([]string(nil), out.UserMFASettingList...),
	}
	for _, attr := range out.UserAttributes {
		switch aws.ToString(attr.Name) {
		case "sub":
			state.Sub = aws.ToString(attr.Value)
		case "email_verified":
			state.EmailVerified = strings.EqualFold(aws.ToString(attr.Value), "true")
		}
	}
	if state.CognitoUsername == "" {
		state.CognitoUsername = identifier
	}
	return state, nil
}

// GetUserSubjectSub consulta o provedor e devolve (exists, sub, err).
func (c *AuthClient) GetUserSubjectSub(ctx context.Context, identifier string) (bool, string, error) {
	st, err := c.GetUserAuthState(ctx, identifier)
	if err != nil {
		return false, "", err
	}
	return st.Exists, st.Sub, nil
}

// HasUser indica se o usuário já existe no User Pool do Cognito.
func (c *AuthClient) HasUser(ctx context.Context, identifier string) (bool, error) {
	st, err := c.GetUserAuthState(ctx, identifier)
	if err != nil {
		return false, err
	}
	return st.Exists, nil
}

// ActivateUserWithPassword ativa um usuário pré-cadastrado (ex.: cliente do portal)
// definindo sua senha definitiva e marcando o e-mail como verificado.
func (c *AuthClient) ActivateUserWithPassword(ctx context.Context, email, password string) (string, error) {
	email = normalizeEmail(email)
	if email == "" || strings.TrimSpace(password) == "" {
		return "", errors.New("e-mail e senha obrigatórios para ativação")
	}
	st, err := c.GetUserAuthState(ctx, email)
	if err != nil {
		return "", err
	}
	if !st.Exists {
		created, createErr := c.cip.AdminCreateUser(ctx, &cognitoidentityprovider.AdminCreateUserInput{
			UserPoolId:    aws.String(c.userPoolID),
			Username:      aws.String(email),
			MessageAction: types.MessageActionTypeSuppress,
			UserAttributes: []types.AttributeType{
				{Name: aws.String("email"), Value: aws.String(email)},
				{Name: aws.String("email_verified"), Value: aws.String("true")},
			},
		})
		if createErr != nil {
			return "", fmt.Errorf("cognito activate user create: %w", createErr)
		}
		if err := c.UpdateUserPassword(ctx, email, password); err != nil {
			return "", err
		}
		if created.User != nil && aws.ToString(created.User.Username) != "" {
			return aws.ToString(created.User.Username), nil
		}
		return email, nil
	}
	if !st.Enabled {
		return "", auth.ErrAccountInactive
	}
	if err := c.UpdateUserPassword(ctx, st.CognitoUsername, password); err != nil {
		return "", err
	}
	if err := c.MarkEmailVerified(ctx, st.CognitoUsername); err != nil {
		return "", err
	}
	if st.Sub != "" {
		return st.Sub, nil
	}
	return st.CognitoUsername, nil
}

// AdminGlobalSignOut revoga sessões e refresh tokens do usuário no Cognito via Admin API.
func (c *AuthClient) AdminGlobalSignOut(ctx context.Context, identifier string) error {
	st, err := c.GetUserAuthState(ctx, identifier)
	if err != nil {
		return err
	}
	if !st.Exists {
		return nil
	}
	_, err = c.cip.AdminUserGlobalSignOut(ctx, &cognitoidentityprovider.AdminUserGlobalSignOutInput{
		UserPoolId: aws.String(c.userPoolID),
		Username:   aws.String(st.CognitoUsername),
	})
	if err != nil {
		return fmt.Errorf("cognito admin global sign out: %w", err)
	}
	return nil
}

// AssociateSoftwareToken inicia o vínculo de autenticador TOTP via AccessToken ou Session de desafio.
func (c *AuthClient) AssociateSoftwareToken(ctx context.Context, accessToken, challengeSession string) (string, string, error) {
	in := &cognitoidentityprovider.AssociateSoftwareTokenInput{}
	switch {
	case strings.TrimSpace(challengeSession) != "":
		in.Session = aws.String(strings.TrimSpace(challengeSession))
	case strings.TrimSpace(accessToken) != "":
		in.AccessToken = aws.String(strings.TrimSpace(accessToken))
	default:
		return "", "", errors.New("access token ou challenge session obrigatório para associar TOTP")
	}
	out, err := c.cip.AssociateSoftwareToken(ctx, in)
	if err != nil {
		return "", "", mapAuthError(err)
	}
	return aws.ToString(out.SecretCode), aws.ToString(out.Session), nil
}

// VerifySoftwareToken valida o primeiro código TOTP gerado no aplicativo autenticador.
func (c *AuthClient) VerifySoftwareToken(ctx context.Context, accessToken, challengeSession, code, deviceName string) (string, error) {
	code = strings.TrimSpace(code)
	if code == "" {
		return "", auth.ErrInvalidMFACode
	}
	if strings.TrimSpace(deviceName) == "" {
		deviceName = "Suitee"
	}
	in := &cognitoidentityprovider.VerifySoftwareTokenInput{
		UserCode:           aws.String(code),
		FriendlyDeviceName: aws.String(strings.TrimSpace(deviceName)),
	}
	switch {
	case strings.TrimSpace(challengeSession) != "":
		in.Session = aws.String(strings.TrimSpace(challengeSession))
	case strings.TrimSpace(accessToken) != "":
		in.AccessToken = aws.String(strings.TrimSpace(accessToken))
	default:
		return "", errors.New("access token ou challenge session obrigatório para verificar TOTP")
	}
	out, err := c.cip.VerifySoftwareToken(ctx, in)
	if err != nil {
		return "", mapAuthError(err)
	}
	if out.Status != types.VerifySoftwareTokenResponseTypeSuccess {
		return "", auth.ErrInvalidMFACode
	}
	return aws.ToString(out.Session), nil
}

// SetUserTOTPMFA habilita ou desabilita SOFTWARE_TOKEN_MFA para o usuário no Cognito.
func (c *AuthClient) SetUserTOTPMFA(ctx context.Context, identifier string, enabled bool) error {
	st, err := c.GetUserAuthState(ctx, identifier)
	if err != nil {
		return err
	}
	if !st.Exists {
		return fmt.Errorf("usuário não encontrado")
	}
	_, err = c.cip.AdminSetUserMFAPreference(ctx, &cognitoidentityprovider.AdminSetUserMFAPreferenceInput{
		UserPoolId: aws.String(c.userPoolID),
		Username:   aws.String(st.CognitoUsername),
		SoftwareTokenMfaSettings: &types.SoftwareTokenMfaSettingsType{
			Enabled:      enabled,
			PreferredMfa: enabled,
		},
	})
	if err != nil {
		return mapAuthError(err)
	}
	return nil
}

// RespondToSoftwareTokenChallenge conclui o desafio SOFTWARE_TOKEN_MFA retornando os tokens Cognito.
func (c *AuthClient) RespondToSoftwareTokenChallenge(ctx context.Context, challengeSession, email, code string) (*supabaseauth.Session, error) {
	email = normalizeEmail(email)
	code = strings.TrimSpace(code)
	if strings.TrimSpace(challengeSession) == "" || email == "" || code == "" {
		return nil, auth.ErrInvalidMFACode
	}
	cognitoUsername := email
	if st, err := c.GetUserAuthState(ctx, email); err != nil {
		return nil, err
	} else if st.Exists && st.CognitoUsername != "" {
		cognitoUsername = st.CognitoUsername
	}
	responses := map[string]string{
		"USERNAME":                cognitoUsername,
		"SOFTWARE_TOKEN_MFA_CODE": code,
	}
	if sh := c.secretHash(cognitoUsername); sh != nil {
		responses["SECRET_HASH"] = *sh
	}
	out, err := c.cip.RespondToAuthChallenge(ctx, &cognitoidentityprovider.RespondToAuthChallengeInput{
		ClientId:           aws.String(c.clientID),
		ChallengeName:      types.ChallengeNameTypeSoftwareTokenMfa,
		Session:            aws.String(strings.TrimSpace(challengeSession)),
		ChallengeResponses: responses,
	})
	if err != nil {
		return nil, mapAuthError(err)
	}
	return authResultToSession(out.AuthenticationResult, email)
}

// IssueSessionForVerifiedOTP cria (se ausente, ex.: cliente pré-cadastrado via
// ensure-client) e autentica via CUSTOM_AUTH sem alterar nenhuma senha.
func (c *AuthClient) IssueSessionForVerifiedOTP(ctx context.Context, email string) (*supabaseauth.Session, error) {
	email = normalizeEmail(email)
	if email == "" {
		return nil, errors.New("e-mail obrigatório para sessão OTP")
	}
	if c.serverClientID == "" || c.serverClientSecret == "" || c.otpBridgeSecret == "" {
		return nil, errors.New("COGNITO_SERVER_CLIENT_ID, COGNITO_SERVER_CLIENT_SECRET e COGNITO_OTP_BRIDGE_SECRET são obrigatórios para OTP no Cognito")
	}

	userOut, err := c.cip.AdminGetUser(ctx, &cognitoidentityprovider.AdminGetUserInput{
		UserPoolId: aws.String(c.userPoolID),
		Username:   aws.String(email),
	})
	if err != nil {
		var notFound *types.UserNotFoundException
		if !errors.As(err, &notFound) {
			return nil, fmt.Errorf("cognito admin get user: %w", err)
		}
		created, createErr := c.cip.AdminCreateUser(ctx, &cognitoidentityprovider.AdminCreateUserInput{
			UserPoolId:    aws.String(c.userPoolID),
			Username:      aws.String(email),
			MessageAction: types.MessageActionTypeSuppress,
			UserAttributes: []types.AttributeType{
				{Name: aws.String("email"), Value: aws.String(email)},
				{Name: aws.String("email_verified"), Value: aws.String("true")},
			},
		})
		if createErr != nil {
			return nil, fmt.Errorf("cognito admin create portal user: %w", createErr)
		}
		if err := c.UpdateUserPassword(ctx, email, generateTempPassword()); err != nil {
			return nil, err
		}
		cognitoName := email
		if created.User != nil && aws.ToString(created.User.Username) != "" {
			cognitoName = aws.ToString(created.User.Username)
		}
		userOut = &cognitoidentityprovider.AdminGetUserOutput{
			Username: aws.String(cognitoName),
			Enabled:  true,
		}
	}
	if !userOut.Enabled {
		return nil, auth.ErrAccountInactive
	}

	cognitoUsername := aws.ToString(userOut.Username)
	if cognitoUsername == "" {
		cognitoUsername = email
	}

	initOut, err := c.cip.AdminInitiateAuth(ctx, &cognitoidentityprovider.AdminInitiateAuthInput{
		UserPoolId: aws.String(c.userPoolID),
		ClientId:   aws.String(c.serverClientID),
		AuthFlow:   types.AuthFlowTypeCustomAuth,
		AuthParameters: map[string]string{
			"USERNAME":    cognitoUsername,
			"SECRET_HASH": ComputeSecretHash(c.serverClientID, c.serverClientSecret, cognitoUsername),
		},
	})
	if err != nil {
		return nil, fmt.Errorf("cognito custom auth init: %w", err)
	}

	if initOut.AuthenticationResult != nil {
		sess, sessErr := authResultToSession(initOut.AuthenticationResult, email)
		if sessErr == nil && c.store != nil && sess.RefreshToken != "" {
			_ = c.store.Set(ctx, refreshUserRedisPrefix+sha256Hex(sess.RefreshToken), cognitoUsername, cognitoRefreshMapTTL)
		}
		return sess, sessErr
	}

	challengeUser := strings.TrimSpace(initOut.ChallengeParameters["USERNAME"])
	if challengeUser == "" {
		challengeUser = cognitoUsername
	}
	answer := SignOTPBridgeAnswer(c.otpBridgeSecret, challengeUser, time.Now().Unix())
	respOut, err := c.cip.AdminRespondToAuthChallenge(ctx, &cognitoidentityprovider.AdminRespondToAuthChallengeInput{
		UserPoolId:    aws.String(c.userPoolID),
		ClientId:      aws.String(c.serverClientID),
		ChallengeName: types.ChallengeNameTypeCustomChallenge,
		Session:       initOut.Session,
		ChallengeResponses: map[string]string{
			"USERNAME":    challengeUser,
			"ANSWER":      answer,
			"SECRET_HASH": ComputeSecretHash(c.serverClientID, c.serverClientSecret, challengeUser),
		},
	})
	if err != nil {
		return nil, fmt.Errorf("cognito custom auth respond: %w", err)
	}

	sess, err := authResultToSession(respOut.AuthenticationResult, email)
	if err != nil {
		return nil, err
	}
	if c.store != nil && sess.RefreshToken != "" {
		_ = c.store.Set(ctx, refreshUserRedisPrefix+sha256Hex(sess.RefreshToken), challengeUser, cognitoRefreshMapTTL)
	}
	return sess, nil
}

// SignOTPBridgeAnswer gera o desafio HMAC-SHA256 esperado pela Lambda
// VerifyAuthChallengeResponse do Cognito no formato "<unix_sec>.<hmac_hex>".
func SignOTPBridgeAnswer(secret, username string, unixSec int64) string {
	ts := strconv.FormatInt(unixSec, 10)
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(username + ":" + ts))
	return ts + "." + hex.EncodeToString(mac.Sum(nil))
}

// ─── App Metadata ─────────────────────────────────────────────────────────────

// cognitoAttributeName mapeia chaves do app_metadata do GoTrue para nomes de
// atributo do schema do User Pool no Cognito. Atributos padrão OIDC (ex.: name,
// email) NÃO aceitam o prefixo `custom:` no Cognito.
func cognitoAttributeName(key string) string {
	switch key {
	case "name", "email":
		return key
	default:
		return "custom:" + key
	}
}

func (c *AuthClient) resolveCognitoUsername(ctx context.Context, identifier string) string {
	target := strings.TrimSpace(identifier)
	if target == "" {
		return ""
	}
	if st, stErr := c.GetUserAuthState(ctx, target); stErr == nil && st.Exists && st.CognitoUsername != "" {
		return st.CognitoUsername
	}
	return target
}

// ResolveCognitoUsernameByEmail resolve o Username real no Cognito via e-mail (para contas cujo Postgres account_id != sub).
func (c *AuthClient) ResolveCognitoUsernameByEmail(ctx context.Context, email string) (string, bool, error) {
	st, err := c.GetUserAuthState(ctx, normalizeEmail(email))
	if err != nil {
		return "", false, err
	}
	if !st.Exists {
		return "", false, nil
	}
	if st.CognitoUsername != "" {
		return st.CognitoUsername, true, nil
	}
	return st.Sub, true, nil
}

// UpdateAppMetadata atualiza os atributos customizados do usuário no Cognito.
// O mapa app_metadata do GoTrue é mapeado para custom:* attributes (exceto
// atributos padrão OIDC como name/email).
func (c *AuthClient) UpdateAppMetadata(ctx context.Context, userID string, appMetadata map[string]interface{}) error {
	var attrs []types.AttributeType
	for k, v := range appMetadata {
		attrName := cognitoAttributeName(k)
		attrValue := formatMetadataAttributeValue(v)
		// Não enviar atributo OIDC padrão vazio (ex.: name == "") para evitar rejeição de schema
		if (attrName == "name" || attrName == "email") && strings.TrimSpace(attrValue) == "" {
			continue
		}
		attrs = append(attrs, types.AttributeType{
			Name:  aws.String(attrName),
			Value: aws.String(attrValue),
		})
	}
	if len(attrs) == 0 {
		return nil
	}

	target := c.resolveCognitoUsername(ctx, userID)
	_, err := c.cip.AdminUpdateUserAttributes(ctx, &cognitoidentityprovider.AdminUpdateUserAttributesInput{
		UserPoolId:     aws.String(c.userPoolID),
		Username:       aws.String(target),
		UserAttributes: attrs,
	})
	if err != nil {
		return fmt.Errorf("cognito update app metadata: %w", err)
	}
	return nil
}

// ─── Password ─────────────────────────────────────────────────────────────────

func (c *AuthClient) UpdateUserPassword(ctx context.Context, userID, password string) error {
	target := c.resolveCognitoUsername(ctx, userID)
	_, err := c.cip.AdminSetUserPassword(ctx, &cognitoidentityprovider.AdminSetUserPasswordInput{
		UserPoolId: aws.String(c.userPoolID),
		Username:   aws.String(target),
		Password:   aws.String(password),
		Permanent:  true,
	})
	if err != nil {
		return fmt.Errorf("cognito update password: %w", err)
	}
	return nil
}

// ─── GetUser ─────────────────────────────────────────────────────────────────

// GetUser valida o access token e retorna o subject (sub) do usuário.
func (c *AuthClient) GetUser(ctx context.Context, accessToken string) (string, error) {
	if strings.TrimSpace(accessToken) == "" {
		return "", errors.New("access token obrigatório")
	}
	out, err := c.cip.GetUser(ctx, &cognitoidentityprovider.GetUserInput{
		AccessToken: aws.String(accessToken),
	})
	if err != nil {
		return "", fmt.Errorf("cognito get user: %w", err)
	}
	// O sub do Cognito está em UserAttributes
	for _, attr := range out.UserAttributes {
		if aws.ToString(attr.Name) == "sub" {
			return aws.ToString(attr.Value), nil
		}
	}
	return aws.ToString(out.Username), nil
}

// ─── DeleteUser ───────────────────────────────────────────────────────────────

func (c *AuthClient) DeleteUser(ctx context.Context, userID string) error {
	target := strings.TrimSpace(userID)
	if target != "" {
		if st, stErr := c.GetUserAuthState(ctx, target); stErr == nil {
			if !st.Exists {
				return nil
			}
			if st.CognitoUsername != "" {
				target = st.CognitoUsername
			}
		}
	}
	_, err := c.cip.AdminDeleteUser(ctx, &cognitoidentityprovider.AdminDeleteUserInput{
		UserPoolId: aws.String(c.userPoolID),
		Username:   aws.String(target),
	})
	if err != nil {
		var notFound *types.UserNotFoundException
		if errors.As(err, &notFound) {
			return nil
		}
		return fmt.Errorf("cognito delete user: %w", err)
	}
	return nil
}

// ─── Recovery Link (Redis + Resend) ───────────────────────────────────────────

// GenerateRecoveryLink não é utilizado no Cognito (o fluxo de link usa
// GenerateRecoveryTokenHash + PasswordService.buildRecoveryURL + Resend).
func (c *AuthClient) GenerateRecoveryLink(_ context.Context, _ string, _ string) (string, error) {
	return "", errors.New("cognito uses tokenized recovery link via Resend")
}

// GenerateRecoveryTokenHash verifica que a conta existe e está ativa no Cognito
// (independentemente de email_verified, pois a entrega é feita pelo Resend) e
// gera um token criptograficamente aleatório armazenado como hash SHA-256 no Redis.
func (c *AuthClient) GenerateRecoveryTokenHash(ctx context.Context, email string) (string, error) {
	email = normalizeEmail(email)
	if email == "" {
		return "", errors.New("e-mail obrigatório para recuperação")
	}

	userOut, err := c.cip.AdminGetUser(ctx, &cognitoidentityprovider.AdminGetUserInput{
		UserPoolId: aws.String(c.userPoolID),
		Username:   aws.String(email),
	})
	if err != nil {
		return "", mapAuthError(err)
	}
	if !userOut.Enabled {
		return "", auth.ErrAccountInactive
	}

	return c.IssueRecoveryToken(ctx, email)
}

// IssueRecoveryToken gera e persiste um token single-use de redefinição de senha no Redis.
func (c *AuthClient) IssueRecoveryToken(ctx context.Context, email string) (string, error) {
	email = normalizeEmail(email)
	if email == "" {
		return "", errors.New("e-mail obrigatório para recuperação")
	}
	if c.store == nil {
		return "", errors.New("redis store required for cognito password recovery")
	}

	rawBytes := make([]byte, 32)
	if _, err := rand.Read(rawBytes); err != nil {
		return "", fmt.Errorf("gerar token de recuperação: %w", err)
	}
	token := base64.RawURLEncoding.EncodeToString(rawBytes)
	ttl := c.recoveryTTL
	if ttl <= 0 {
		ttl = defaultRecoveryTokenTTL
	}
	if err := c.store.Set(ctx, recoveryRedisPrefix+sha256Hex(token), email, ttl); err != nil {
		return "", fmt.Errorf("salvar token de recuperação: %w", err)
	}
	return token, nil
}

// ResetPasswordByRecoveryToken consome o token single-use do Redis, aplica a
// nova senha definitiva no Cognito, marca email_verified=true (posse provada pelo
// e-mail recebido) e revoga todas as sessões ativas.
func (c *AuthClient) ResetPasswordByRecoveryToken(ctx context.Context, tokenHash, newPassword string) (string, string, error) {
	tokenHash = strings.TrimSpace(tokenHash)
	if tokenHash == "" {
		return "", "", errors.New("token_hash obrigatório")
	}
	if c.store == nil {
		return "", "", errors.New("redis store required for cognito password recovery")
	}

	key := recoveryRedisPrefix + sha256Hex(tokenHash)
	var email string
	var err error
	if atomicStore, ok := c.store.(tokenGetDelStore); ok {
		email, err = atomicStore.GetDel(ctx, key)
	} else {
		email, err = c.store.Get(ctx, key)
		if err == nil {
			_ = c.store.Delete(ctx, key)
		}
	}
	email = normalizeEmail(email)
	if err != nil || email == "" {
		return "", "", errors.New("token de recuperação inválido ou expirado")
	}

	userOut, err := c.cip.AdminGetUser(ctx, &cognitoidentityprovider.AdminGetUserInput{
		UserPoolId: aws.String(c.userPoolID),
		Username:   aws.String(email),
	})
	if err != nil {
		var notFound *types.UserNotFoundException
		if errors.As(err, &notFound) {
			sub, actErr := c.ActivateUserWithPassword(ctx, email, newPassword)
			if actErr != nil {
				return "", "", actErr
			}
			return sub, email, nil
		}
		return "", "", mapAuthError(err)
	}
	if !userOut.Enabled {
		return "", "", auth.ErrAccountInactive
	}

	cognitoUsername := aws.ToString(userOut.Username)
	if cognitoUsername == "" {
		cognitoUsername = email
	}
	userID := ""
	for _, attr := range userOut.UserAttributes {
		if aws.ToString(attr.Name) == "sub" {
			userID = aws.ToString(attr.Value)
			break
		}
	}
	if userID == "" {
		userID = cognitoUsername
	}

	if err := c.UpdateUserPassword(ctx, cognitoUsername, newPassword); err != nil {
		return "", "", err
	}
	// Quem recebeu e usou o link enviado ao e-mail provou posse da caixa postal.
	_ = c.MarkEmailVerified(ctx, cognitoUsername)
	_, _ = c.cip.AdminUserGlobalSignOut(ctx, &cognitoidentityprovider.AdminUserGlobalSignOutInput{
		UserPoolId: aws.String(c.userPoolID),
		Username:   aws.String(cognitoUsername),
	})

	return userID, email, nil
}

// VerifyRecoveryTokenHash mantido apenas por compatibilidade da interface
// supabaseauth.Client; o fluxo de produção Cognito usa ResetPasswordByRecoveryToken.
func (c *AuthClient) VerifyRecoveryTokenHash(_ context.Context, _ string) (*supabaseauth.Session, error) {
	return nil, errors.New("use ResetPasswordByRecoveryToken for cognito recovery")
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

func authResultToSession(result *types.AuthenticationResultType, email string) (*supabaseauth.Session, error) {
	if result == nil || result.AccessToken == nil {
		return nil, errors.New("cognito não retornou sessão")
	}
	sess := &supabaseauth.Session{
		AccessToken: aws.ToString(result.AccessToken),
		Email:       email,
	}
	if result.RefreshToken != nil {
		sess.RefreshToken = aws.ToString(result.RefreshToken)
	}
	// Extrair sub do IdToken (ou fallback do AccessToken no refresh) sem verificar assinatura
	if result.IdToken != nil {
		if sub, err := extractSubFromJWT(aws.ToString(result.IdToken)); err == nil && sub != "" {
			sess.UserID = sub
		}
	}
	if sess.UserID == "" && result.AccessToken != nil {
		if sub, err := extractSubFromJWT(aws.ToString(result.AccessToken)); err == nil && sub != "" {
			sess.UserID = sub
		}
	}
	return sess, nil
}

// extractSubFromJWT extrai o campo "sub" do payload JWT sem verificar assinatura.
// Usado apenas para extrair o UserID do IdToken do Cognito — a verificação real
// de assinatura acontece no middleware JWKS de cada serviço.
func extractSubFromJWT(token string) (string, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return "", errors.New("token JWT inválido")
	}
	// base64url sem padding
	padded := parts[1]
	switch len(padded) % 4 {
	case 2:
		padded += "=="
	case 3:
		padded += "="
	}
	payload, err := base64.URLEncoding.DecodeString(padded)
	if err != nil {
		// Tentar RawURLEncoding (sem padding)
		payload, err = base64.RawURLEncoding.DecodeString(parts[1])
		if err != nil {
			return "", fmt.Errorf("decode JWT payload: %w", err)
		}
	}
	var claims map[string]interface{}
	if err := json.Unmarshal(payload, &claims); err != nil {
		return "", fmt.Errorf("parse JWT claims: %w", err)
	}
	sub, _ := claims["sub"].(string)
	return sub, nil
}

func mapAuthError(err error) error {
	if err == nil {
		return nil
	}
	var notAuth *types.NotAuthorizedException
	if errors.As(err, &notAuth) {
		return fmt.Errorf("credenciais inválidas")
	}
	var userNotFound *types.UserNotFoundException
	if errors.As(err, &userNotFound) {
		return fmt.Errorf("usuário não encontrado")
	}
	var codeMismatch *types.CodeMismatchException
	if errors.As(err, &codeMismatch) {
		return auth.ErrInvalidMFACode
	}
	var expiredCode *types.ExpiredCodeException
	if errors.As(err, &expiredCode) {
		return auth.ErrMFAChallengeExpired
	}
	var enableTotpErr *types.EnableSoftwareTokenMFAException
	if errors.As(err, &enableTotpErr) {
		return auth.ErrInvalidMFACode
	}
	var softwareTokenNotFound *types.SoftwareTokenMFANotFoundException
	if errors.As(err, &softwareTokenNotFound) {
		return auth.ErrInvalidMFACode
	}
	return err
}

// secretHash calcula o SECRET_HASH exigido pelo Cognito quando o App Client tem secret.
func (c *AuthClient) secretHash(username string) *string {
	if c.clientSecret == "" || username == "" {
		return nil
	}
	return aws.String(ComputeSecretHash(c.clientID, c.clientSecret, username))
}

// ComputeSecretHash calcula HMAC-SHA256(clientSecret, username + clientID) em base64.
func ComputeSecretHash(clientID, clientSecret, username string) string {
	mac := hmac.New(sha256.New, []byte(clientSecret))
	mac.Write([]byte(username + clientID))
	return base64.StdEncoding.EncodeToString(mac.Sum(nil))
}

func formatMetadataAttributeValue(v interface{}) string {
	switch val := v.(type) {
	case nil:
		return ""
	case string:
		return val
	case []string:
		b, err := json.Marshal(val)
		if err != nil {
			return "[]"
		}
		return string(b)
	default:
		return fmt.Sprintf("%v", val)
	}
}

// generateTempPassword gera senha temporária criptograficamente aleatória
// atendendo a política do Cognito (min 8 chars, maiúscula, minúscula, número e símbolo).
func generateTempPassword() string {
	const (
		upper  = "ABCDEFGHJKLMNPQRSTUVWXYZ"
		lower  = "abcdefghijkmnopqrstuvwxyz"
		digits = "23456789"
		syms   = "!@#$%&*"
		all    = upper + lower + digits + syms
	)
	pick := func(charset string) byte {
		n, err := rand.Int(rand.Reader, big.NewInt(int64(len(charset))))
		if err != nil {
			return charset[0]
		}
		return charset[n.Int64()]
	}
	buf := make([]byte, 16)
	buf[0] = pick(upper)
	buf[1] = pick(lower)
	buf[2] = pick(digits)
	buf[3] = pick(syms)
	for i := 4; i < len(buf); i++ {
		buf[i] = pick(all)
	}
	return string(buf)
}

// Verificação em tempo de compilação: *AuthClient deve implementar supabaseauth.Client.
var _ supabaseauth.Client = (*AuthClient)(nil)
