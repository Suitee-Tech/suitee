package service

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"math/big"
	"reflect"
	"strconv"
	"strings"
	"time"

	"github.com/oginoino/toca-auth/internal/domain/auth"
	supabaseauth "github.com/oginoino/toca-auth/internal/infrastructure/supabase"
)

const (
	emailVerifyRedisPrefix = "auth:email_verify:"
	portalOTPRedisPrefix   = "auth:portal_otp:email:"
	emailVerifyCodeTTL     = 15 * time.Minute
	portalOTPCodeTTL       = 10 * time.Minute
	maxOTPVerifyAttempts   = 5
)

var (
	errInvalidOrExpiredCode = errors.New("invalid or expired code")
	// ErrEmailNotVerified é retornado no Login quando o usuário possui conta
	// válida e senha correta, mas ainda não confirmou o código enviado ao e-mail.
	ErrEmailNotVerified = auth.ErrEmailNotVerified
)

// emailVerifier descreve provedores (como Amazon Cognito) que armazenam o
// atributo email_verified separadamente do status de confirmação da conta.
type emailVerifier interface {
	IsEmailVerified(ctx context.Context, identifier string) (bool, error)
	MarkEmailVerified(ctx context.Context, identifier string) error
}

// otpSessionIssuer é implementado pelo adapter Cognito para emitir sessão após
// validação de OTP no Redis+Resend sem sobrescrever senhas via ForgotPassword.
type otpSessionIssuer interface {
	IssueSessionForVerifiedOTP(ctx context.Context, email string) (*supabaseauth.Session, error)
}

// directRecoveryResetter é implementado pelo adapter Cognito para trocar a
// senha definitiva com token single-use via Redis + Resend.
type directRecoveryResetter interface {
	ResetPasswordByRecoveryToken(ctx context.Context, tokenHash, newPassword string) (userID string, email string, err error)
}

type serviceEmailVerifier interface {
	VerifyEmailService(ctx context.Context, email string) error
}

type legacyEmailVerifier interface {
	VerifyEmail(ctx context.Context, email string) error
}

func markLocalCredentialVerified(ctx context.Context, repo interface{}, email string) {
	email = strings.ToLower(strings.TrimSpace(email))
	if repo == nil || email == "" {
		return
	}
	if v, ok := repo.(serviceEmailVerifier); ok {
		_ = v.VerifyEmailService(ctx, email)
		return
	}
	if v, ok := repo.(legacyEmailVerifier); ok {
		_ = v.VerifyEmail(ctx, email)
	}
}

func isNilOTPStore(store otpStore) bool {
	if store == nil {
		return true
	}
	v := reflect.ValueOf(store)
	return v.Kind() == reflect.Pointer && v.IsNil()
}

func generateSixDigitCode() (string, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(1000000))
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("%06d", n.Int64()), nil
}

func codeKey(prefix, identifier string) string {
	norm := strings.ToLower(strings.TrimSpace(identifier))
	sum := sha256.Sum256([]byte(norm))
	return prefix + hex.EncodeToString(sum[:])
}

func hashVerificationCode(code string) string {
	sum := sha256.Sum256([]byte(strings.TrimSpace(code)))
	return hex.EncodeToString(sum[:])
}

func parseStoredCodeRecord(raw string) (currHash string, attempts int, prevHash string, ok bool) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", 0, "", false
	}
	parts := strings.Split(trimmed, "|")
	if len(parts) < 2 || len(parts) > 3 {
		return "", 0, "", false
	}
	n, err := strconv.Atoi(parts[1])
	if err != nil || parts[0] == "" {
		return "", 0, "", false
	}
	if len(parts) == 3 {
		prevHash = parts[2]
	}
	return parts[0], n, prevHash, true
}

func formatStoredCodeRecord(currHash string, attempts int, prevHash string) string {
	if prevHash != "" && prevHash != currHash {
		return currHash + "|" + strconv.Itoa(attempts) + "|" + prevHash
	}
	return currHash + "|" + strconv.Itoa(attempts)
}

func issueStoredCode(ctx context.Context, store otpStore, prefix, identifier string, ttl time.Duration) (string, error) {
	if isNilOTPStore(store) {
		return "", errors.New("redis store unavailable")
	}
	code, err := generateSixDigitCode()
	if err != nil {
		return "", err
	}
	key := codeKey(prefix, identifier)
	prevHash := ""
	if existingRaw, getErr := store.Get(ctx, key); getErr == nil {
		if existingHash, existingAttempts, _, ok := parseStoredCodeRecord(existingRaw); ok && existingAttempts < maxOTPVerifyAttempts {
			prevHash = existingHash
		}
	}
	payload := formatStoredCodeRecord(hashVerificationCode(code), 0, prevHash)
	if err := store.Set(ctx, key, payload, ttl); err != nil {
		return "", err
	}
	return code, nil
}

func verifyStoredCode(ctx context.Context, store otpStore, prefix, identifier, code string, ttl time.Duration) error {
	if isNilOTPStore(store) {
		return errors.New("redis store unavailable")
	}
	code = strings.TrimSpace(code)
	if len(code) != 6 {
		return errInvalidOrExpiredCode
	}
	key := codeKey(prefix, identifier)
	raw, err := store.Get(ctx, key)
	if err != nil || strings.TrimSpace(raw) == "" {
		return errInvalidOrExpiredCode
	}
	expectedHash, attempts, prevHash, ok := parseStoredCodeRecord(raw)
	if !ok || attempts >= maxOTPVerifyAttempts {
		_ = store.Delete(ctx, key)
		return errInvalidOrExpiredCode
	}

	gotHash := hashVerificationCode(code)
	matchCurr := subtle.ConstantTimeCompare([]byte(gotHash), []byte(expectedHash)) == 1
	matchPrev := prevHash != "" && subtle.ConstantTimeCompare([]byte(gotHash), []byte(prevHash)) == 1
	if matchCurr || matchPrev {
		_ = store.Delete(ctx, key)
		return nil
	}

	nextAttempts := attempts + 1
	if nextAttempts >= maxOTPVerifyAttempts {
		_ = store.Delete(ctx, key)
		return errInvalidOrExpiredCode
	}
	_ = store.Set(ctx, key, formatStoredCodeRecord(expectedHash, nextAttempts, prevHash), ttl)
	return errInvalidOrExpiredCode
}
