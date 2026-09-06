import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PortalMessages } from './PortalMessages';

const mocks = vi.hoisted(() => ({
  setActiveChannel: vi.fn(),
  refreshChannels: vi.fn(),
  refreshMessages: vi.fn(),
  sendMessage: vi.fn(),
  retryMessage: vi.fn(),
  uploadAttachment: vi.fn(),
  addReaction: vi.fn(),
  removeReaction: vi.fn(),
  editMessage: vi.fn(),
  deleteMessage: vi.fn(),
  togglePinMessage: vi.fn(),
  togglePinChannel: vi.fn(),
  toggleMuteChannel: vi.fn(),
  sendTyping: vi.fn(),
}));

vi.mock('../hooks/usePortalChannels', () => ({
  usePortalChannels: () => ({
    channels: [
      {
        id: 'channel-1',
        name: 'Conversa com Cliente do Portal',
        type: 'direct',
        status: 'open',
        participants: ['portal-client', 'operator-1'],
        updated_at: '2026-09-06T13:00:00.000Z',
        last_message: {
          id: 'message-1',
          channel_id: 'channel-1',
          sender_id: 'operator-1',
          sender_name: 'Maria Corretora',
          content: 'Olá, em que posso ajudar?',
          sent_at: '2026-09-06T13:00:00.000Z',
          read_by: ['operator-1'],
        },
      },
    ],
    activeChannel: {
      id: 'channel-1',
      name: 'Conversa com Cliente do Portal',
      type: 'direct',
      status: 'open',
      participants: ['portal-client', 'operator-1'],
    },
    setActiveChannel: mocks.setActiveChannel,
    messages: [
      {
        id: 'message-1',
        channel_id: 'channel-1',
        sender_id: 'operator-1',
        sender_name: 'Maria Corretora',
        content: 'Olá, em que posso ajudar?',
        sent_at: '2026-09-06T13:00:00.000Z',
        read_by: ['operator-1'],
        _status: 'sent',
      },
    ],
    isLoading: false,
    isLoadingChannels: false,
    isLoadingMessages: false,
    channelsError: null,
    messagesError: null,
    refreshChannels: mocks.refreshChannels,
    refreshMessages: mocks.refreshMessages,
    sendMessage: mocks.sendMessage,
    retryMessage: mocks.retryMessage,
    uploadAttachment: mocks.uploadAttachment,
    addReaction: mocks.addReaction,
    removeReaction: mocks.removeReaction,
    editMessage: mocks.editMessage,
    deleteMessage: mocks.deleteMessage,
    togglePinMessage: mocks.togglePinMessage,
    togglePinChannel: mocks.togglePinChannel,
    toggleMuteChannel: mocks.toggleMuteChannel,
    sendTyping: mocks.sendTyping,
    myAccountId: 'portal-client',
    typingUsers: {},
    brokerInfo: { name: 'Maria Corretora' },
    isConnected: true,
  }),
}));

describe('PortalMessages', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.sendMessage.mockResolvedValue({ id: 'sent-message' });
    mocks.editMessage.mockResolvedValue({ id: 'message-1', content: 'Atualizada' });
  });

  it('presents the broker-facing conversation and exposes the same message actions as the admin chat', () => {
    render(<PortalMessages />);

    expect(screen.getAllByText('Maria Corretora').length).toBeGreaterThan(0);
    expect(screen.queryByText('Conversa com Cliente do Portal')).not.toBeInTheDocument();
    expect(screen.getAllByText('Olá, em que posso ajudar?').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Ações da mensagem' }));
    expect(screen.getByRole('button', { name: 'Responder' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copiar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fixar' })).toBeInTheDocument();
  });

  it('replies, emits typing and sends with Enter', async () => {
    render(<PortalMessages />);
    fireEvent.click(screen.getByRole('button', { name: 'Ações da mensagem' }));
    fireEvent.click(screen.getByRole('button', { name: 'Responder' }));

    const input = screen.getByRole('textbox', { name: 'Mensagem' });
    fireEvent.change(input, { target: { value: 'Quero agendar uma visita' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(mocks.sendTyping).toHaveBeenCalledWith('channel-1');
    await waitFor(() =>
      expect(mocks.sendMessage).toHaveBeenCalledWith(
        'channel-1',
        'Quero agendar uma visita',
        expect.objectContaining({ id: 'message-1' }),
        [],
      ),
    );
  });
});
