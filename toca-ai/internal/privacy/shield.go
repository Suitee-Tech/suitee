package privacy

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/oginoino/toca/pkg/pii"
)

var (
	reVaultToken  = regexp.MustCompile(`«PII:([A-Z]+):(\d+)»`)
	reOCRNameLine = regexp.MustCompile(`(?im)(?:\|\s*|\*\*\s*)?(?:nome(?:\s+completo)?|titular|portador(?:a)?|filia[çc][ãa]o|m[ãa]e|pai|locat[áa]rio|locador|fiador|comprador|vendedor)(?:\s*\*\*)?\s*(?:\|\s*|[:\-]\s*)([A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ\s'.-]{2,70})`)
)

// Session provides PII tokenization, detokenization, masked persistence formatting,
// and live authorized output hydration scoped to a single conversation/request.
type Session struct {
	mu      sync.Mutex
	scope   Scope
	store   VaultStore
	state   *VaultState
	changed bool
}

// NewSession loads (or initializes) an isolated PII vault session for scope.
func NewSession(ctx context.Context, store VaultStore, scope Scope) (*Session, error) {
	if store == nil {
		store = NewMemoryVaultStore()
	}
	st, err := store.Load(ctx, scope)
	if err != nil {
		return nil, err
	}
	return &Session{
		scope: scope,
		store: store,
		state: st,
	}, nil
}

// NewEphemeralSession returns an in-memory-only session for single-request workflows
// such as synchronous document extraction (never touches Redis or DB).
func NewEphemeralSession() *Session {
	return &Session{
		store: NewMemoryVaultStore(),
		state: newVaultState(),
	}
}

// Save persists modified vault entries to the backing store using optimistic CAS,
// retrying with a non-destructive merge when concurrent turns modify the same vault.
func (s *Session) Save(ctx context.Context) error {
	const maxCASRetries = 5
	for attempt := 0; attempt < maxCASRetries; attempt++ {
		s.mu.Lock()
		if !s.changed || s.store == nil {
			s.mu.Unlock()
			return nil
		}
		snapshot := cloneVaultState(s.state)
		s.changed = false
		s.mu.Unlock()

		err := s.store.Save(ctx, s.scope, snapshot)
		if err == nil {
			s.mu.Lock()
			s.state.Version = snapshot.Version
			s.state.casLoaded = snapshot.casLoaded
			s.state.casEnv = snapshot.casEnv
			s.mu.Unlock()
			return nil
		}
		if !errors.Is(err, ErrVaultConflict) {
			s.mu.Lock()
			s.changed = true
			s.mu.Unlock()
			return err
		}

		remote, loadErr := s.store.Load(ctx, s.scope)
		if loadErr != nil {
			s.mu.Lock()
			s.changed = true
			s.mu.Unlock()
			return loadErr
		}
		s.mu.Lock()
		mergeVaultStatesLocked(remote, s.state)
		s.state = remote
		s.changed = true
		s.mu.Unlock()
	}
	return ErrVaultConflict
}

// TryClaimPendingAction atomically claims confirmation execution for actionID
// so double-clicks or parallel requests cannot run non-idempotent tools twice.
func (s *Session) TryClaimPendingAction(ctx context.Context, actionID string, ttl time.Duration) (bool, error) {
	if s == nil || s.store == nil {
		return true, nil
	}
	return s.store.TryClaimAction(ctx, s.scope, actionID, ttl)
}

func mergeVaultStatesLocked(dst *VaultState, src *VaultState) {
	if dst == nil || src == nil {
		return
	}
	ensureVaultMaps(dst)
	for kind, seq := range src.NextSeq {
		if seq > dst.NextSeq[kind] {
			dst.NextSeq[kind] = seq
		}
	}
	for tok, entry := range src.ByToken {
		if existing, exists := dst.ByToken[tok]; !exists {
			dst.ByToken[tok] = entry
		} else if promoteEntryMetadata(&existing, entry.TargetEntity, entry.TargetID) {
			dst.ByToken[tok] = existing
		}
	}
	for vk, tok := range src.ByValueKey {
		if _, exists := dst.ByValueKey[vk]; !exists {
			dst.ByValueKey[vk] = tok
		}
	}
	for actID, inputs := range src.PendingActions {
		if _, exists := dst.PendingActions[actID]; !exists {
			if cloned, ok := cloneAnyValue(inputs).(map[string]any); ok {
				dst.PendingActions[actID] = cloned
			}
		}
	}
}

// TokenizeText replaces sensitive spans in untrusted free text with stable
// session tokens («PII:TIPO:N»). Any literal token markers forged by untrusted input
// are escaped before scanning so callers cannot spoof vault tokens.
func (s *Session) TokenizeText(text, targetEntity, targetID string) string {
	if text == "" {
		return ""
	}
	safe := escapeForgedMarkers(text)
	matches := pii.ScanText(safe)
	if len(matches) == 0 {
		return safe
	}
	var b strings.Builder
	b.Grow(len(safe))
	last := 0
	for _, m := range matches {
		b.WriteString(safe[last:m.Start])
		tok := s.registerLocked(m.Kind, m.Value, targetEntity, targetID)
		b.WriteString(tok)
		last = m.End
	}
	b.WriteString(safe[last:])
	return b.String()
}

// TokenizeJSON converts a JSON-compatible map/slice/struct tree into a copy where
// PII fields and text spans are replaced by session tokens.
func (s *Session) TokenizeJSON(v any, hintEntity string) any {
	if v == nil {
		return nil
	}
	raw, err := json.Marshal(v)
	if err != nil {
		return v
	}
	var tree any
	if err := json.Unmarshal(raw, &tree); err != nil {
		return v
	}
	return s.tokenizeNode("", tree, hintEntity, "")
}

// TokenizeJSONText parses JSON bytes/strings when possible and returns tokenized text.
func (s *Session) TokenizeJSONText(raw string, hintEntity string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	var tree any
	if strings.HasPrefix(trimmed, "{") || strings.HasPrefix(trimmed, "[") {
		if err := json.Unmarshal([]byte(trimmed), &tree); err == nil {
			tokenized := s.tokenizeNode("", tree, hintEntity, "")
			if out, err := json.Marshal(tokenized); err == nil {
				return string(out)
			}
		}
	}
	return s.TokenizeText(raw, hintEntity, "")
}

// TokenizeDocumentText tokenizes free-text OCR Markdown (CNH, RG, contracts, income proofs),
// adding explicit labeled personal-name detection before general PII scanning.
func (s *Session) TokenizeDocumentText(text, docID string) string {
	if text == "" {
		return ""
	}
	safe := escapeForgedMarkers(text)
	// First tokenize explicit labeled person names (Nome Completo, Filiação, Locatário...)
	matches := reOCRNameLine.FindAllStringSubmatchIndex(safe, -1)
	if len(matches) > 0 {
		var b strings.Builder
		b.Grow(len(safe))
		last := 0
		for _, sub := range matches {
			if len(sub) < 4 || sub[2] < 0 || sub[3] <= sub[2] {
				continue
			}
			val := strings.TrimSpace(strings.TrimRight(safe[sub[2]:sub[3]], "| "))
			if val == "" || strings.EqualFold(val, "cpf") || strings.EqualFold(val, "cnpj") {
				continue
			}
			end := sub[2] + len(strings.TrimRight(safe[sub[2]:sub[3]], "| "))
			b.WriteString(safe[last:sub[2]])
			b.WriteString(s.registerLocked(pii.KindName, val, "document", docID))
			last = end
		}
		b.WriteString(safe[last:])
		safe = b.String()
	}
	return s.TokenizeText(safe, "document", docID)
}

// DetokenizeStringBestEffort resolves known session tokens in extraction responses,
// leaving unrecognized non-token literals intact and stripping unknown forged markers.
func (s *Session) DetokenizeStringBestEffort(text string) string {
	if text == "" || !strings.Contains(text, TokenPrefix) {
		return text
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return reVaultToken.ReplaceAllStringFunc(text, func(tok string) string {
		if entry, ok := s.state.ByToken[tok]; ok {
			return entry.Raw
		}
		return "<dado-protegido>"
	})
}

// PreserveOrDetokenizeArgs resolves args submitted from a user confirmation form:
// if the user left a masked preview untouched (either matching baseArgs token «PII:...»
// or uniquely matching vaultEntry.Masked in persisted prose actions), keep/restore the
// original session token so the MCP call executes with real data.
func (s *Session) PreserveOrDetokenizeArgs(baseArgs map[string]any, submitted map[string]any) (map[string]any, error) {
	if baseArgs == nil {
		baseArgs = map[string]any{}
	}
	if submitted == nil {
		submitted = map[string]any{}
	}
	s.mu.Lock()
	merged := s.preserveOrRecoverMapLocked(baseArgs, submitted)
	s.mu.Unlock()
	return s.DetokenizeMap(merged)
}

// RegisterPendingActionInputs binds the pre-persistence tokenized inputs_default of a
// pending suitee_action to the encrypted session vault so later confirmation can
// detokenize the exact «PII:...» tokens without exposing tokens in DB or UI, even when
// multiple contacts share identical masked suffixes (e.g. "***0346").
func (s *Session) RegisterPendingActionInputs(actionID string, inputs map[string]any) {
	id := strings.TrimSpace(actionID)
	if id == "" || len(inputs) == 0 {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	ensureVaultMaps(s.state)
	if cloned, ok := cloneAnyValue(inputs).(map[string]any); ok {
		s.state.PendingActions[id] = cloned
		s.changed = true
	}
}

// ResolvePendingActionInputs merges vaulted «PII:...» tokens recorded for actionID back into
// fallbackArgs when Postgres/UI persisted only masked previews.
func (s *Session) ResolvePendingActionInputs(actionID string, fallbackArgs map[string]any) map[string]any {
	id := strings.TrimSpace(actionID)
	out := make(map[string]any, len(fallbackArgs))
	for k, v := range fallbackArgs {
		out[k] = v
	}
	if id == "" {
		return out
	}
	s.mu.Lock()
	stored, ok := s.state.PendingActions[id]
	s.mu.Unlock()
	if !ok || len(stored) == 0 {
		return out
	}
	return mergeTokenizedDefaults(stored, out)
}

func mergeTokenizedDefaults(stored, fallback map[string]any) map[string]any {
	out := make(map[string]any, len(stored)+len(fallback))
	for k, fv := range fallback {
		out[k] = fv
	}
	for k, sv := range stored {
		if svMap, ok := sv.(map[string]any); ok {
			fbMap, _ := out[k].(map[string]any)
			out[k] = mergeTokenizedDefaults(svMap, fbMap)
			continue
		}
		if svStr, ok := sv.(string); ok && strings.Contains(svStr, TokenPrefix) {
			out[k] = svStr
			continue
		}
		if _, exists := out[k]; !exists {
			out[k] = sv
		}
	}
	return out
}

// RecoverAndDetokenizeArgs restores any unambiguous session vault tokens referenced by
// masked preview strings on PII-keyed fields before detokenizing tool call arguments.
func (s *Session) RecoverAndDetokenizeArgs(args map[string]any) (map[string]any, error) {
	if args == nil {
		return nil, nil
	}
	s.mu.Lock()
	recovered := s.preserveOrRecoverMapLocked(args, args)
	s.mu.Unlock()
	return s.DetokenizeMap(recovered)
}

func (s *Session) preserveOrRecoverMapLocked(baseMap, subMap map[string]any) map[string]any {
	merged := make(map[string]any, len(baseMap)+len(subMap))
	for k, baseVal := range baseMap {
		if _, present := subMap[k]; !present {
			merged[k] = s.preserveOrRecoverNodeLocked(k, baseVal, baseVal)
		}
	}
	for k, subVal := range subMap {
		merged[k] = s.preserveOrRecoverNodeLocked(k, baseMap[k], subVal)
	}
	return merged
}

func (s *Session) preserveOrRecoverNodeLocked(key string, baseNode, subNode any) any {
	switch subVal := subNode.(type) {
	case map[string]any:
		baseMap, _ := baseNode.(map[string]any)
		return s.preserveOrRecoverMapLocked(baseMap, subVal)
	case []any:
		baseSlice, _ := baseNode.([]any)
		out := make([]any, len(subVal))
		for i, item := range subVal {
			var baseItem any
			if i < len(baseSlice) {
				baseItem = baseSlice[i]
			}
			out[i] = s.preserveOrRecoverNodeLocked(key, baseItem, item)
		}
		return out
	case string:
		trimmedSub := strings.TrimSpace(subVal)
		if trimmedSub == "" {
			return subVal
		}
		origStr, okOrig := baseNode.(string)
		if okOrig && strings.HasPrefix(origStr, TokenPrefix) {
			if entry, exists := s.state.ByToken[origStr]; exists {
				if trimmedSub == origStr ||
					trimmedSub == entry.Masked ||
					(entry.Kind == pii.KindEmail && strings.EqualFold(trimmedSub, entry.Masked)) {
					return origStr
				}
			}
		}
		kindHint, hasPIIKey := pii.InferKindFromKey(key)
		unchangedFromBase := okOrig && strings.TrimSpace(origStr) == trimmedSub
		if unchangedFromBase || hasPIIKey {
			if entry, ok := s.matchUniqueMaskedLocked(trimmedSub, kindHint); ok {
				return entry.Token
			}
		}
		return subVal
	default:
		return subNode
	}
}

// MaskArgsForPersistence converts tool arguments into an irreversibly masked map for
// ai.tool_invocations and logs at any nesting depth.
func (s *Session) MaskArgsForPersistence(args any) map[string]any {
	if args == nil {
		return map[string]any{}
	}
	m, ok := args.(map[string]any)
	if !ok || m == nil {
		return map[string]any{}
	}
	maskedAny := pii.MaskAnyStrict(m)
	if out, ok := s.formatAnyForPersistence(maskedAny).(map[string]any); ok && out != nil {
		return out
	}
	return map[string]any{}
}

func (s *Session) formatAnyForPersistence(node any) any {
	switch val := node.(type) {
	case map[string]any:
		res := make(map[string]any, len(val))
		for k, v := range val {
			res[k] = s.formatAnyForPersistence(v)
		}
		return res
	case []any:
		res := make([]any, len(val))
		for i, v := range val {
			res[i] = s.formatAnyForPersistence(v)
		}
		return res
	case string:
		return s.FormatForPersistence(val)
	default:
		return node
	}
}

func (s *Session) tokenizeNode(key string, node any, hintEntity, hintID string) any {
	switch val := node.(type) {
	case map[string]any:
		entity := inferEntityContext(key, val, hintEntity)
		recID := extractRecordID(val, hintID)
		isPropertyListing := looksLikePropertyListing(entity, val)
		out := make(map[string]any, len(val))
		for k, child := range val {
			if isPropertyListing && isPublicListingField(k) {
				out[k] = child
				continue
			}
			out[k] = s.tokenizeNode(k, child, entity, recID)
		}
		return out
	case []any:
		out := make([]any, len(val))
		for i, child := range val {
			out[i] = s.tokenizeNode(key, child, hintEntity, hintID)
		}
		return out
	case string:
		if val == "" {
			return val
		}
		safe := escapeForgedMarkers(val)
		if kind, ok := pii.InferKindFromKey(key); ok && !isTechnicalIDOrRoute(safe) {
			if kind == pii.KindDocument {
				kind = inferDocumentKind(safe)
			}
			// Do not confuse empty placeholders or non-PII labels with secrets.
			return s.registerLocked(kind, safe, hintEntity, hintID)
		}
		return s.TokenizeText(safe, hintEntity, hintID)
	default:
		return node
	}
}

// DetokenizeMap resolves any «PII:...» tokens inside tool invocation arguments back
// to real values from the current scoped vault. Returns ErrTokenNotFound if any
// token is missing from this session's vault (fail-closed against cross-session or
// forged tokens).
func (s *Session) DetokenizeMap(args map[string]any) (map[string]any, error) {
	if args == nil {
		return nil, nil
	}
	out := make(map[string]any, len(args))
	for k, v := range args {
		resolved, err := s.detokenizeNode(v)
		if err != nil {
			return nil, err
		}
		out[k] = resolved
	}
	return out, nil
}

// DetokenizeString resolves all session tokens within text, failing closed if an
// unknown token marker is encountered.
func (s *Session) DetokenizeString(text string) (string, error) {
	matches := reVaultToken.FindAllStringIndex(text, -1)
	if len(matches) == 0 {
		return text, nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	var b strings.Builder
	b.Grow(len(text))
	last := 0
	for _, loc := range matches {
		tok := text[loc[0]:loc[1]]
		entry, ok := s.state.ByToken[tok]
		if !ok {
			return "", fmt.Errorf("%w: %s", ErrTokenNotFound, tok)
		}
		b.WriteString(text[last:loc[0]])
		b.WriteString(entry.Raw)
		last = loc[1]
	}
	b.WriteString(text[last:])
	return b.String(), nil
}

// FormatForUserDisplay converts LLM tokens into the UI presentation policy:
//   - TierOperationalName (names) -> hydrated raw value for live authorized screen view
//   - TierAlwaysMasked & TierRevealable -> masked representation
// Also scrubs any residual untokenized PII patterns via pii.MaskText, and returns
// revealable_pii metadata only for active TierRevealable tokens referenced in text.
func (s *Session) FormatForUserDisplay(text string) (string, []RevealableToken) {
	if text == "" {
		return "", nil
	}
	s.mu.Lock()
	var revealable []RevealableToken
	seenReveal := make(map[string]struct{})
	resolved := reVaultToken.ReplaceAllStringFunc(text, func(tok string) string {
		entry, ok := s.state.ByToken[tok]
		if !ok {
			return "<dado-protegido>"
		}
		switch entry.Tier {
		case TierOperationalName:
			return entry.Raw
		case TierRevealable:
			if _, exists := seenReveal[entry.Token]; !exists {
				seenReveal[entry.Token] = struct{}{}
				revealable = append(revealable, RevealableToken{
					Token:        entry.Token,
					Kind:         entry.Kind,
					Masked:       entry.Masked,
					TargetEntity: entry.TargetEntity,
					TargetID:     entry.TargetID,
				})
			}
			return entry.Masked
		default:
			return entry.Masked
		}
	})
	s.mu.Unlock()

	// Never leave residual CPF/CNPJ/email/phone/secret patterns unmasked in display text,
	// unless the match was already a registered TierOperationalName or belongs to a
	// masked fragment.
	maskedText := s.maskResidualPreservingNames(resolved)
	sort.Slice(revealable, func(i, j int) bool { return revealable[i].Token < revealable[j].Token })
	return maskedText, revealable
}

// FormatForPersistence irreversibly masks ALL tiers (including names) and any raw
// patterns for DB history, tool_invocations, logs, and browser cache.
func (s *Session) FormatForPersistence(text string) string {
	if text == "" {
		return ""
	}
	s.mu.Lock()
	resolved := reVaultToken.ReplaceAllStringFunc(text, func(tok string) string {
		if entry, ok := s.state.ByToken[tok]; ok {
			return entry.Masked
		}
		return "<dado-protegido>"
	})
	s.mu.Unlock()
	return pii.MaskText(resolved)
}

// FormatSummaryForPersistence masks all PII and truncates cleanly on rune boundaries.
func (s *Session) FormatSummaryForPersistence(text string, maxRunes int) string {
	masked := s.FormatForPersistence(text)
	masked = strings.TrimSpace(masked)
	if maxRunes <= 0 {
		return masked
	}
	runes := []rune(masked)
	if len(runes) <= maxRunes {
		return masked
	}
	return string(runes[:maxRunes])
}

// RestoreTokensFromMaskedForLLM re-hydrates unambiguous masked PII values in historical
// messages back to their session «PII:...» tokens before sending context to the LLM.
// This keeps raw PII hidden from the LLM while preventing masked strings (e.g. e***s@gmail.com)
// from leaking into multi-turn retry arguments.
func (s *Session) RestoreTokensFromMaskedForLLM(text string) string {
	if text == "" {
		return ""
	}
	s.mu.Lock()
	candidates := s.uniqueMaskPairsLocked()
	s.mu.Unlock()
	if len(candidates) == 0 {
		return text
	}
	out := text
	for _, pair := range candidates {
		out = replaceMaskedBoundarySafe(out, pair.masked, pair.token)
	}
	return out
}

// MatchRevealableByMasked returns active TierRevealable metadata when masked uniquely matches
// a session vault entry (used when linking revealable metadata to display text).
func (s *Session) MatchRevealableByMasked(masked string) (RevealableToken, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	entry, ok := s.matchUniqueMaskedLocked(masked, "")
	if !ok || entry.Tier != TierRevealable {
		return RevealableToken{}, false
	}
	return RevealableToken{
		Token:        entry.Token,
		Kind:         entry.Kind,
		Masked:       entry.Masked,
		TargetEntity: entry.TargetEntity,
		TargetID:     entry.TargetID,
	}, true
}

type maskedTokenPair struct {
	masked string
	token  string
}

func (s *Session) uniqueMaskPairsLocked() []maskedTokenPair {
	counts := make(map[string]int, len(s.state.ByToken))
	entriesByMask := make(map[string]VaultEntry, len(s.state.ByToken))
	for _, entry := range s.state.ByToken {
		m := strings.TrimSpace(entry.Masked)
		if !isSafeRecoverableMask(m) {
			continue
		}
		// Never guess single-word name initials (e.g. "B***") inside prose history.
		if entry.Kind == pii.KindName && !strings.Contains(m, " ") {
			continue
		}
		key := m
		if entry.Kind == pii.KindEmail {
			key = strings.ToLower(m)
		}
		counts[key]++
		entriesByMask[key] = entry
	}
	out := make([]maskedTokenPair, 0, len(entriesByMask))
	for key, entry := range entriesByMask {
		if counts[key] == 1 {
			out = append(out, maskedTokenPair{masked: entry.Masked, token: entry.Token})
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if len(out[i].masked) != len(out[j].masked) {
			return len(out[i].masked) > len(out[j].masked)
		}
		return out[i].masked < out[j].masked
	})
	return out
}

func (s *Session) matchUniqueMaskedLocked(masked string, kindHint pii.Kind) (VaultEntry, bool) {
	trimmed := strings.TrimSpace(masked)
	if !isSafeRecoverableMask(trimmed) {
		return VaultEntry{}, false
	}
	var allMatches []VaultEntry
	var hintedMatches []VaultEntry
	for _, entry := range s.state.ByToken {
		m := strings.TrimSpace(entry.Masked)
		matched := m == trimmed || (entry.Kind == pii.KindEmail && strings.EqualFold(m, trimmed))
		if !matched {
			continue
		}
		allMatches = append(allMatches, entry)
		if kindHint != "" && entryMatchesKindHint(entry.Kind, kindHint) {
			hintedMatches = append(hintedMatches, entry)
		}
	}
	if len(allMatches) == 1 {
		return allMatches[0], true
	}
	if len(allMatches) > 1 {
		if allShareCanonicalValue(allMatches) {
			return allMatches[0], true
		}
		if kindHint != "" {
			if len(hintedMatches) == 1 || (len(hintedMatches) > 1 && allShareCanonicalValue(hintedMatches)) {
				return hintedMatches[0], true
			}
		}
	}
	return VaultEntry{}, false
}

func allShareCanonicalValue(entries []VaultEntry) bool {
	if len(entries) == 0 {
		return false
	}
	base := string(entries[0].Kind) + "|" + canonicalValueKey(entries[0].Kind, entries[0].Raw)
	for _, e := range entries[1:] {
		if string(e.Kind)+"|"+canonicalValueKey(e.Kind, e.Raw) != base {
			return false
		}
	}
	return true
}

func entryMatchesKindHint(entryKind, hint pii.Kind) bool {
	if entryKind == hint {
		return true
	}
	if hint == pii.KindDocument {
		return entryKind == pii.KindCPF || entryKind == pii.KindCNPJ || entryKind == pii.KindDocument
	}
	return false
}

func isSafeRecoverableMask(masked string) bool {
	if len(masked) < 5 {
		return false
	}
	switch masked {
	case "<dado-protegido>", "<redacted>", "<address-redacted>", "<birth-date-redacted>", "R$ ••••", "[credenciais removidas]":
		return false
	}
	if !strings.Contains(masked, "***") && !strings.Contains(masked, "••••") && !strings.Contains(masked, "**/**/") {
		return false
	}
	alnum := 0
	for _, r := range masked {
		if isWordRune(r) {
			alnum++
		}
	}
	return alnum >= 2
}

func replaceMaskedBoundarySafe(text, target, replacement string) string {
	if target == "" || text == "" {
		return text
	}
	var b strings.Builder
	searchStart := 0
	for searchStart < len(text) {
		idx := strings.Index(text[searchStart:], target)
		if idx < 0 {
			b.WriteString(text[searchStart:])
			break
		}
		absIdx := searchStart + idx
		endIdx := absIdx + len(target)

		validLeft := true
		if absIdx > 0 {
			prevRune, _ := utf8.DecodeLastRuneInString(text[:absIdx])
			firstTarget, _ := utf8.DecodeRuneInString(target)
			if prevRune == '*' || prevRune == '•' {
				validLeft = false
			} else if isWordRune(firstTarget) && isWordRune(prevRune) {
				validLeft = false
			}
		}
		validRight := true
		if endIdx < len(text) {
			nextRune, _ := utf8.DecodeRuneInString(text[endIdx:])
			lastTarget, _ := utf8.DecodeLastRuneInString(target)
			if nextRune == '*' || nextRune == '•' {
				validRight = false
			} else if isWordRune(lastTarget) && isWordRune(nextRune) {
				validRight = false
			}
		}

		if validLeft && validRight {
			b.WriteString(text[searchStart:absIdx])
			b.WriteString(replacement)
			searchStart = endIdx
		} else {
			b.WriteString(text[searchStart : absIdx+1])
			searchStart = absIdx + 1
		}
	}
	return b.String()
}

func isWordRune(r rune) bool {
	return (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '_'
}

// ActiveRevealableTokens returns metadata for all TierRevealable entries currently
// present in this conversation vault (used when loading recent history).
func (s *Session) ActiveRevealableTokens() []RevealableToken {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]RevealableToken, 0)
	for _, entry := range s.state.ByToken {
		if entry.Tier != TierRevealable {
			continue
		}
		out = append(out, RevealableToken{
			Token:        entry.Token,
			Kind:         entry.Kind,
			Masked:       entry.Masked,
			TargetEntity: entry.TargetEntity,
			TargetID:     entry.TargetID,
		})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Token < out[j].Token })
	return out
}

// PeekRevealable validates that a token exists in the vault and is classified
// as TierRevealable without consuming rate-limit quota.
func (s *Session) PeekRevealable(token string) (VaultEntry, error) {
	token = strings.TrimSpace(token)
	s.mu.Lock()
	entry, ok := s.state.ByToken[token]
	s.mu.Unlock()
	if !ok {
		return VaultEntry{}, ErrTokenNotFound
	}
	if entry.Tier != TierRevealable {
		return VaultEntry{}, fmt.Errorf("%w: %s", ErrRevealForbidden, entry.Kind)
	}
	return entry, nil
}

// ConsumeRevealQuota consumes one per-account reveal slot after authorization
// has succeeded.
func (s *Session) ConsumeRevealQuota(ctx context.Context) error {
	if s.store == nil {
		return nil
	}
	allowed, err := s.store.AllowReveal(ctx, s.scope.TenantID, s.scope.AccountID, RevealLimit, RevealWindow)
	if err != nil {
		return err
	}
	if !allowed {
		return ErrRevealRateLimited
	}
	return nil
}

// Reveal resolves a single TierRevealable token for an authorized user after enforcing
// policy tier and per-account rate limiting.
func (s *Session) Reveal(ctx context.Context, token string) (VaultEntry, error) {
	entry, err := s.PeekRevealable(token)
	if err != nil {
		return VaultEntry{}, err
	}
	if err := s.ConsumeRevealQuota(ctx); err != nil {
		return VaultEntry{}, err
	}
	return entry, nil
}

// HoldsIncompleteTokenSuffix reports whether a streaming chunk ends inside an
// unclosed «PII:... token so the SSE emitter can buffer only those bytes briefly.
func HoldsIncompleteTokenSuffix(buf string) int {
	idx := strings.LastIndex(buf, "«")
	if idx < 0 {
		return -1
	}
	tail := buf[idx:]
	if strings.Contains(tail, TokenSuffix) {
		return -1
	}
	// Limit holdback window so malformed prose cannot stall streaming indefinitely.
	if len(tail) > 32 {
		return -1
	}
	return idx
}

func (s *Session) registerLocked(kind pii.Kind, raw, targetEntity, targetID string) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	ensureVaultMaps(s.state)

	normKey := string(kind) + "|" + canonicalValueKey(kind, raw)
	if existing, ok := s.state.ByValueKey[normKey]; ok {
		if entry, exists := s.state.ByToken[existing]; exists {
			if promoteEntryMetadata(&entry, targetEntity, targetID) {
				s.state.ByToken[existing] = entry
				s.changed = true
			}
		}
		return existing
	}

	label := tokenLabelForKind(kind)
	seq := s.state.NextSeq[label] + 1
	if seq > maxTokensPerID {
		// Fail safe by reusing masked representation rather than unbounded state growth.
		return pii.MaskString(kind, raw)
	}
	s.state.NextSeq[label] = seq
	tok := fmt.Sprintf("%s%s:%d%s", TokenPrefix, label, seq, TokenSuffix)

	entry := VaultEntry{
		Token:        tok,
		Kind:         kind,
		Tier:         TierForKind(kind),
		Raw:          raw,
		Masked:       pii.MaskString(kind, raw),
		TargetEntity: targetEntity,
		TargetID:     targetID,
	}
	s.state.ByToken[tok] = entry
	s.state.ByValueKey[normKey] = tok
	s.changed = true
	return tok
}

func (s *Session) detokenizeNode(node any) (any, error) {
	switch val := node.(type) {
	case map[string]any:
		out := make(map[string]any, len(val))
		for k, child := range val {
			res, err := s.detokenizeNode(child)
			if err != nil {
				return nil, err
			}
			out[k] = res
		}
		return out, nil
	case []any:
		out := make([]any, len(val))
		for i, child := range val {
			res, err := s.detokenizeNode(child)
			if err != nil {
				return nil, err
			}
			out[i] = res
		}
		return out, nil
	case string:
		return s.DetokenizeString(val)
	default:
		return node, nil
	}
}

func (s *Session) maskResidualPreservingNames(text string) string {
	return pii.MaskText(text)
}

func escapeForgedMarkers(s string) string {
	if !strings.Contains(s, TokenPrefix) {
		return s
	}
	return strings.ReplaceAll(s, TokenPrefix, "[PII:")
}

func canonicalValueKey(kind pii.Kind, raw string) string {
	trimmed := strings.TrimSpace(raw)
	switch kind {
	case pii.KindPhone:
		var b strings.Builder
		for _, r := range trimmed {
			if r >= '0' && r <= '9' {
				b.WriteRune(r)
			}
		}
		d := b.String()
		// Normalize +55 / 55 BR country prefix so "(11) 93425-0346" and "+5511934250346"
		// share the exact same vault token instead of creating colliding "***0346" masks.
		if strings.HasPrefix(d, "55") && (len(d) == 12 || len(d) == 13) {
			d = d[2:]
		}
		if d != "" {
			return d
		}
	case pii.KindCPF, pii.KindCNPJ:
		var b strings.Builder
		for _, r := range trimmed {
			if r >= '0' && r <= '9' {
				b.WriteRune(r)
			}
		}
		if d := b.String(); d != "" {
			return d
		}
	case pii.KindEmail, pii.KindName:
		return strings.ToLower(trimmed)
	}
	return trimmed
}

func inferDocumentKind(val string) pii.Kind {
	var digits int
	for _, r := range val {
		if r >= '0' && r <= '9' {
			digits++
		}
	}
	if digits == 14 {
		return pii.KindCNPJ
	}
	if digits == 11 {
		return pii.KindCPF
	}
	return pii.KindDocument
}

func inferEntityContext(parentKey string, obj map[string]any, fallback string) string {
	lowerKey := strings.ToLower(parentKey)
	switch {
	case strings.Contains(lowerKey, "lead"):
		return "lead"
	case strings.Contains(lowerKey, "deal"):
		return "deal"
	case strings.Contains(lowerKey, "broker") || strings.Contains(lowerKey, "corretor"):
		return "broker"
	case strings.Contains(lowerKey, "owner") || strings.Contains(lowerKey, "proprietario"):
		return "owner"
	case strings.Contains(lowerKey, "party") || strings.Contains(lowerKey, "parties"):
		return "party"
	case strings.Contains(lowerKey, "signer") || strings.Contains(lowerKey, "signator"):
		return "signer"
	case strings.Contains(lowerKey, "contract"):
		return "contract"
	case strings.Contains(lowerKey, "transfer") || strings.Contains(lowerKey, "charge") || strings.Contains(lowerKey, "invoice"):
		return "financial"
	case strings.Contains(lowerKey, "propert") || strings.Contains(lowerKey, "imove"):
		return "property"
	}
	if _, ok := obj["property_type"]; ok {
		return "property"
	}
	if _, ok := obj["pipeline_stage"]; ok {
		return "deal"
	}
	if _, ok := obj["stage"]; ok {
		if _, hasLead := obj["lead_id"]; hasLead {
			return "deal"
		}
	}
	return fallback
}

func extractRecordID(obj map[string]any, fallback string) string {
	for _, k := range []string{"id", "lead_id", "deal_id", "contract_id", "broker_id", "party_id", "owner_id", "entity_id"} {
		if v, ok := obj[k].(string); ok && strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	}
	return fallback
}

func looksLikePropertyListing(entity string, obj map[string]any) bool {
	if entity != "property" {
		return false
	}
	if _, hasPropType := obj["property_type"]; hasPropType {
		return true
	}
	if _, hasBedrooms := obj["bedrooms"]; hasBedrooms {
		return true
	}
	if _, hasCode := obj["code"]; hasCode {
		if _, hasPrice := obj["sale_price"]; hasPrice {
			return true
		}
		if _, hasRent := obj["rent_price"]; hasRent {
			return true
		}
	}
	return false
}

func isPublicListingField(key string) bool {
	switch strings.ToLower(strings.TrimSpace(key)) {
	case "street", "rua", "neighborhood", "bairro", "city", "cidade", "state", "uf", "complement", "complemento", "formatted_address", "reference_point":
		return true
	default:
		return false
	}
}

func isGenericSourceEntity(entity string) bool {
	switch strings.ToLower(strings.TrimSpace(entity)) {
	case "", "chat", "history", "screen":
		return true
	default:
		return false
	}
}

func promoteEntryMetadata(existing *VaultEntry, incomingEntity, incomingID string) bool {
	changed := false
	cleanEntity := strings.TrimSpace(incomingEntity)
	cleanID := strings.TrimSpace(incomingID)
	if isGenericSourceEntity(existing.TargetEntity) && !isGenericSourceEntity(cleanEntity) {
		existing.TargetEntity = cleanEntity
		existing.TargetID = cleanID
		changed = true
	} else if existing.TargetID == "" && cleanID != "" &&
		strings.EqualFold(strings.TrimSpace(existing.TargetEntity), cleanEntity) {
		existing.TargetID = cleanID
		changed = true
	}
	return changed
}

func isTechnicalIDOrRoute(val string) bool {
	if strings.HasPrefix(val, "/") {
		return true
	}
	return len(val) == 36 && val[8] == '-' && val[13] == '-' && val[18] == '-' && val[23] == '-'
}
