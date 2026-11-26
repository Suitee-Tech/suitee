package service

import (
	"context"
	"errors"
	"testing"

	pkgcontext "github.com/oginoino/toca/pkg/context"
	"github.com/oginoino/toca/toca-comm/internal/domain/message"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// ─── minimal fake that satisfies repository.MessageRepository ────────────────
//
// A9-tests já definem a9Repo — reutilizamos a struct, mas precisamos de um
// fake mais completo para testar SendMessage, GetMessages, CreateChannel, etc.

type fullFakeRepo struct {
	a9Repo                                      // embed para herdar os stubs
	channels  map[string]*message.Channel      // channelID → Channel
	messages  map[string][]*message.Message    // channelID → []Message
	saveErr   error
	createChErr error
}

func newFullFakeRepo() *fullFakeRepo {
	return &fullFakeRepo{
		channels: make(map[string]*message.Channel),
		messages: make(map[string][]*message.Message),
	}
}

// Registra um canal no fake
func (r *fullFakeRepo) seed(ch *message.Channel) {
	r.channels[ch.ID] = ch
	r.a9Repo.channel = ch
}

// GetChannel — busca pelo tenant
func (r *fullFakeRepo) GetChannel(_ context.Context, id, tenantID string) (*message.Channel, error) {
	ch, ok := r.channels[id]
	if !ok || (tenantID != "" && ch.TenantID != tenantID) {
		return nil, message.ErrChannelNotFound
	}
	return ch, nil
}

// GetChannelForParticipant — busca por participação
func (r *fullFakeRepo) GetChannelForParticipant(_ context.Context, id string, participantIDs []string) (*message.Channel, error) {
	ch, ok := r.channels[id]
	if !ok {
		return nil, message.ErrChannelNotFound
	}
	for _, pid := range participantIDs {
		for _, p := range ch.Participants {
			if p == pid {
				return ch, nil
			}
		}
	}
	return nil, message.ErrChannelNotFound
}

func (r *fullFakeRepo) SaveMessage(_ context.Context, msg *message.Message) error {
	if r.saveErr != nil {
		return r.saveErr
	}
	r.messages[msg.ChannelID] = append(r.messages[msg.ChannelID], msg)
	return nil
}

func (r *fullFakeRepo) GetMessages(_ context.Context, channelID, _ string, limit, offset int) ([]*message.Message, int, error) {
	msgs := r.messages[channelID]
	total := len(msgs)
	if offset >= total {
		return nil, total, nil
	}
	end := offset + limit
	if end > total {
		end = total
	}
	return msgs[offset:end], total, nil
}

func (r *fullFakeRepo) CreateChannel(_ context.Context, ch *message.Channel) error {
	if r.createChErr != nil {
		return r.createChErr
	}
	r.channels[ch.ID] = ch
	return nil
}

func (r *fullFakeRepo) UpdateChannelLastMessage(context.Context, string, string, *message.Message) error {
	return nil
}

func (r *fullFakeRepo) LeadIDsForAccount(_ context.Context, _, _ string) ([]string, error) {
	return nil, nil
}

func (r *fullFakeRepo) ClientAccountForLead(_ context.Context, _, leadID string) (string, error) {
	return "", nil
}

func (r *fullFakeRepo) UpdateChannelParticipants(_ context.Context, _, _ string, _ []string) error {
	return nil
}

func (r *fullFakeRepo) AccountBelongsToTenant(_ context.Context, _, _ string) (bool, error) {
	return true, nil
}

// Stubs para GetMessage (utilizado por EditMessage / DeleteMessage / AddReaction)
func (r *fullFakeRepo) GetMessage(_ context.Context, id, tenantID, _ string) (*message.Message, error) {
	for _, msgs := range r.messages {
		for _, m := range msgs {
			if m.ID == id && m.TenantID == tenantID {
				return m, nil
			}
		}
	}
	return nil, errors.New("message not found")
}

// ─── helpers ─────────────────────────────────────────────────────────────────

func msgTenantCtx(tenantID, accountID string) context.Context {
	ctx := pkgcontext.WithTenantID(context.Background(), tenantID)
	return pkgcontext.WithAccountID(ctx, accountID)
}

func openChannel(id, tenantID string, participants ...string) *message.Channel {
	return &message.Channel{
		ID:           id,
		TenantID:     tenantID,
		Status:       message.ChannelStatusOpen,
		Participants: participants,
		Type:         message.ChannelTypeDirect,
	}
}

// ─── SendMessage ─────────────────────────────────────────────────────────────

func TestMessageService_SendMessage_Success(t *testing.T) {
	repo := newFullFakeRepo()
	ch := openChannel("ch-1", "tenant-1", "user-a", "user-b")
	repo.seed(ch)

	svc := NewMessageService(repo, nil, nil, nil)
	ctx := msgTenantCtx("tenant-1", "user-a")

	msg, err := svc.SendMessage(ctx, "ch-1", "Olá mundo!")
	require.NoError(t, err)
	require.NotNil(t, msg)
	assert.Equal(t, "Olá mundo!", msg.Content)
	assert.Equal(t, "user-a", msg.SenderID)
	assert.Equal(t, "tenant-1", msg.TenantID)
	assert.Equal(t, 1, len(repo.messages["ch-1"]))
}

func TestMessageService_SendMessage_NonParticipantRejected(t *testing.T) {
	repo := newFullFakeRepo()
	repo.seed(openChannel("ch-1", "tenant-1", "user-a", "user-b"))

	svc := NewMessageService(repo, nil, nil, nil)
	ctx := msgTenantCtx("tenant-1", "intruder")

	_, err := svc.SendMessage(ctx, "ch-1", "hack")
	require.Error(t, err)
	assert.Contains(t, err.Error(), "not a participant")
}

func TestMessageService_SendMessage_ClosedChannelRejected(t *testing.T) {
	repo := newFullFakeRepo()
	ch := openChannel("ch-1", "tenant-1", "user-a")
	ch.Status = message.ChannelStatusClosed
	repo.seed(ch)

	svc := NewMessageService(repo, nil, nil, nil)
	ctx := msgTenantCtx("tenant-1", "user-a")

	_, err := svc.SendMessage(ctx, "ch-1", "mensagem")
	require.Error(t, err)
	assert.Contains(t, err.Error(), "closed")
}

func TestMessageService_SendMessage_NoAccountIDFails(t *testing.T) {
	repo := newFullFakeRepo()
	repo.seed(openChannel("ch-1", "tenant-1", "user-a"))

	svc := NewMessageService(repo, nil, nil, nil)
	ctx := pkgcontext.WithTenantID(context.Background(), "tenant-1") // sem account id

	_, err := svc.SendMessage(ctx, "ch-1", "msg")
	require.Error(t, err)
}

func TestMessageService_SendMessage_RepoSaveError(t *testing.T) {
	repo := newFullFakeRepo()
	repo.seed(openChannel("ch-1", "tenant-1", "user-a"))
	repo.saveErr = errors.New("disk full")

	svc := NewMessageService(repo, nil, nil, nil)
	ctx := msgTenantCtx("tenant-1", "user-a")

	_, err := svc.SendMessage(ctx, "ch-1", "olá")
	require.Error(t, err)
	assert.Contains(t, err.Error(), "disk full")
}

// ─── GetMessages ─────────────────────────────────────────────────────────────

func TestMessageService_GetMessages_Success(t *testing.T) {
	repo := newFullFakeRepo()
	ch := openChannel("ch-1", "tenant-1", "user-a")
	repo.seed(ch)

	svc := NewMessageService(repo, nil, nil, nil)
	ctx := msgTenantCtx("tenant-1", "user-a")

	// Envia 3 mensagens para popular o repositório
	for _, text := range []string{"um", "dois", "três"} {
		_, err := svc.SendMessage(ctx, "ch-1", text)
		require.NoError(t, err)
	}

	msgs, total, err := svc.GetMessages(ctx, "ch-1", 10, 0)
	require.NoError(t, err)
	assert.Equal(t, 3, total)
	assert.Len(t, msgs, 3)
}

func TestMessageService_GetMessages_NonParticipantRejected(t *testing.T) {
	repo := newFullFakeRepo()
	repo.seed(openChannel("ch-1", "tenant-1", "user-a"))

	svc := NewMessageService(repo, nil, nil, nil)
	ctx := msgTenantCtx("tenant-1", "intruder")

	_, _, err := svc.GetMessages(ctx, "ch-1", 10, 0)
	require.Error(t, err)
}

func TestMessageService_GetMessages_DefaultLimitApplied(t *testing.T) {
	repo := newFullFakeRepo()
	ch := openChannel("ch-1", "tenant-1", "user-a")
	repo.seed(ch)

	svc := NewMessageService(repo, nil, nil, nil)
	ctx := msgTenantCtx("tenant-1", "user-a")

	// limit=0 deve aplicar default interno (50)
	msgs, _, err := svc.GetMessages(ctx, "ch-1", 0, 0)
	require.NoError(t, err)
	assert.Empty(t, msgs)
}

// ─── CreateChannel ────────────────────────────────────────────────────────────

func TestMessageService_CreateChannel_RequiresTenant(t *testing.T) {
	repo := newFullFakeRepo()
	svc := NewMessageService(repo, nil, nil, nil)

	// Contexto sem tenant
	ctx := pkgcontext.WithAccountID(context.Background(), "user-a")
	_, err := svc.CreateChannel(ctx, "sala", message.ChannelTypeGroup, []string{"user-a"}, "", "")
	require.Error(t, err)
	assert.Contains(t, err.Error(), "tenant ID is required")
}

func TestMessageService_CreateChannel_Success(t *testing.T) {
	repo := newFullFakeRepo()
	svc := NewMessageService(repo, nil, nil, nil)

	ctx := msgTenantCtx("tenant-1", "user-a")
	ch, err := svc.CreateChannel(ctx, "meu-canal", message.ChannelTypeGroup, []string{"user-a", "user-b"}, "", "")
	require.NoError(t, err)
	require.NotNil(t, ch)
	assert.Equal(t, "tenant-1", ch.TenantID)
	assert.Equal(t, message.ChannelTypeGroup, ch.Type)
}

func TestMessageService_CreateChannel_RepoError(t *testing.T) {
	repo := newFullFakeRepo()
	repo.createChErr = errors.New("cannot create")
	svc := NewMessageService(repo, nil, nil, nil)

	ctx := msgTenantCtx("tenant-1", "user-a")
	_, err := svc.CreateChannel(ctx, "ch", message.ChannelTypeGroup, []string{"user-a"}, "", "")
	require.Error(t, err)
	assert.Contains(t, err.Error(), "cannot create")
}

// ─── EnsureChannelForSupport ─────────────────────────────────────────────────

func TestMessageService_EnsureChannelForSupport_CreateNew(t *testing.T) {
	repo := newFullFakeRepo()
	svc := NewMessageService(repo, nil, nil, nil)

	ch, err := svc.EnsureChannelForSupport(context.Background(), "tenant-1", "contract-99", []string{"user-a", "user-b"})
	require.NoError(t, err)
	require.NotNil(t, ch)
	assert.Equal(t, "contract", ch.EntityType)
	assert.Equal(t, "contract-99", ch.EntityID)
	assert.Contains(t, ch.Participants, "user-a")
	assert.Contains(t, ch.Participants, "user-b")
}

func TestMessageService_EnsureChannelForSupport_EmptyIDsFails(t *testing.T) {
	repo := newFullFakeRepo()
	svc := NewMessageService(repo, nil, nil, nil)

	_, err := svc.EnsureChannelForSupport(context.Background(), "", "contract-1", []string{"u1"})
	require.Error(t, err)

	_, err = svc.EnsureChannelForSupport(context.Background(), "tenant-1", "", []string{"u1"})
	require.Error(t, err)
}

func TestMessageService_EnsureChannelForSupport_DeduplicatesParticipants(t *testing.T) {
	repo := newFullFakeRepo()
	svc := NewMessageService(repo, nil, nil, nil)

	ch, err := svc.EnsureChannelForSupport(context.Background(), "t1", "c-1", []string{"u1", "u1", "u1"})
	require.NoError(t, err)
	assert.Len(t, ch.Participants, 1, "participantes duplicados devem ser removidos")
}

// ─── ListChannels ─────────────────────────────────────────────────────────────

func TestMessageService_ListChannels_RequiresTenant(t *testing.T) {
	repo := newFullFakeRepo()
	svc := NewMessageService(repo, nil, nil, nil)

	_, err := svc.ListChannels(pkgcontext.WithAccountID(context.Background(), "u1"), "")
	require.Error(t, err)
	assert.Contains(t, err.Error(), "tenant ID is required")
}

// ─── EnsureDirectChannel ─────────────────────────────────────────────────────

func TestMessageService_EnsureDirectChannel_RequiresTenant(t *testing.T) {
	repo := newFullFakeRepo()
	svc := NewMessageService(repo, nil, nil, nil)

	_, err := svc.EnsureDirectChannel(context.Background(), "", "canal", []string{"u1", "u2"})
	require.Error(t, err)
}
