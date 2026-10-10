import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Inadimplencia } from './Inadimplencia';
import type { Collection } from '../services/collection.service';

const mocks = vi.hoisted(() => ({
  listPage: vi.fn(),
  getById: vi.fn(),
  addAction: vi.fn(),
  update: vi.fn(),
  setJudicial: vi.fn(),
  activateGuarantee: vi.fn(),
  updateGuaranteeStatus: vi.fn(),
  getDashboard: vi.fn(),
  process: vi.fn(),
  canWrite: true,
  canTerminate: true,
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
}));

vi.mock('../services/collection.service', () => ({
  collectionService: {
    listPage: mocks.listPage,
    getById: mocks.getById,
    addAction: mocks.addAction,
    update: mocks.update,
    setJudicial: mocks.setJudicial,
    activateGuarantee: mocks.activateGuarantee,
    updateGuaranteeStatus: mocks.updateGuaranteeStatus,
  },
}));

vi.mock('../services/delinquency.service', () => ({
  delinquencyService: { getDashboard: mocks.getDashboard, process: mocks.process },
}));

vi.mock('sonner', () => ({ toast: { success: mocks.success, error: mocks.error, info: mocks.info } }));
vi.mock('../context/FocusModeContext', () => ({ useFocusMode: () => ({ focusMode: false }) }));
vi.mock('../ui/use-mobile', () => ({ useIsMobile: () => false }));
vi.mock('../permissions/usePermission', () => ({
  usePermission: (id: string) => (id === 'charges:write' ? mocks.canWrite : mocks.canTerminate),
}));

const collection = (overrides: Partial<Collection> = {}): Collection => ({
  id: 'col-1',
  tenant_id: 'tenant-1',
  contract_id: 'ctr-1',
  debtor_id: 'debtor-1',
  debtor_name: 'Gabriela Prado',
  total_debt: 999.99,
  days_overdue: 18,
  charge_ids: ['charge-1'],
  status: 'ACTIVE',
  actions: [],
  created_at: '2026-10-01T10:00:00Z',
  updated_at: '2026-10-01T10:00:00Z',
  ...overrides,
});

const page = (items: Collection[]) => ({
  items,
  total: items.length,
  page: 1,
  limit: 20,
  totalPages: 1,
});

const serverConflict = (message: string) => ({
  response: { status: 409, data: { message } },
});

describe('Gestão de inadimplência', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.canWrite = true;
    mocks.canTerminate = true;
    mocks.listPage.mockResolvedValue(page([collection()]));
    mocks.getById.mockResolvedValue(collection());
    mocks.getDashboard.mockResolvedValue({
      stats: {
        total_overdue: 4,
        total_debt_amount: 123456.78,
        average_debt_amount: 30864.19,
        average_days_overdue: 32,
        active_collections: 7,
        recovery_rate: 41.5,
      },
      aging_report: [{ label: '31-60', min_days: 31, max_days: 60, count: 3, total_debt: 45000 }],
      collection_stats: {
        active: 7,
        negotiated: 2,
        guarantee_activated: 1,
        judicial: 1,
        resolved: 3,
        total_debt: 200000,
        recovered_amount: 30000,
      },
    });
  });

  it('mostra os KPIs do endpoint de delinquency, não a soma da lista', async () => {
    render(<Inadimplencia />);

    // O caso da lista vale R$ 999,99: os KPIs têm de continuar sendo os do servidor.
    const kpis = await screen.findByLabelText('Indicadores de inadimplência');
    const totalCard = within(kpis).getByText('Total em Atraso').closest('div')?.parentElement as HTMLElement;
    expect(within(totalCard).getByText(/123\.456,78/)).toBeInTheDocument();
    expect(within(totalCard).queryByText(/999,99/)).not.toBeInTheDocument();

    const activeCard = within(kpis).getByText('Em Cobrança').closest('div')?.parentElement as HTMLElement;
    expect(within(activeCard).getByText('7')).toBeInTheDocument();
    expect(within(kpis).getByText(/41,5%/)).toBeInTheDocument();
    expect(within(kpis).getByText('31-60 dias')).toBeInTheDocument();
  });

  it('não transforma o 409 do judicial em sucesso', async () => {
    mocks.setJudicial.mockRejectedValue(
      serverConflict('invalid collection status transition: ACTIVE -> JUDICIAL'),
    );
    render(<Inadimplencia />);
    await screen.findByText('Gabriela Prado');

    fireEvent.click(screen.getByTitle('Processo Judicial'));
    const dialog = screen.getByRole('dialog', { name: 'Processo Judicial' });
    fireEvent.change(within(dialog).getByLabelText('Número do Processo (CNJ) *'), {
      target: { value: '0000000-00.0000.0.00.0000' },
    });
    fireEvent.change(within(dialog).getByLabelText('Vara/Comarca *'), {
      target: { value: '1ª Vara Cível de São Paulo' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Registrar Processo' }));

    await waitFor(() => expect(mocks.setJudicial).toHaveBeenCalledTimes(1));
    expect(mocks.setJudicial).toHaveBeenCalledWith(
      'col-1',
      expect.objectContaining({ case_number: '0000000-00.0000.0.00.0000', court: '1ª Vara Cível de São Paulo' }),
    );
    expect(mocks.success).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(mocks.error).toHaveBeenCalledWith(
        'invalid collection status transition: ACTIVE -> JUDICIAL',
      ),
    );
    // O painel continua aberto para o usuário corrigir o dado.
    expect(screen.getByRole('dialog', { name: 'Processo Judicial' })).toBeInTheDocument();
  });

  it('aciona a garantia enviando tipo, valor e motivo para o endpoint do domínio', async () => {
    mocks.activateGuarantee.mockResolvedValue(
      collection({ status: 'GUARANTEE_ACTIVATED', guarantee: {
        type: 'FIADOR',
        amount: 1500,
        reason: 'Três parcelas em atraso',
        status: 'REQUESTED',
        requested_at: '2026-10-10T10:00:00Z',
        updated_at: '2026-10-10T10:00:00Z',
      } }),
    );
    render(<Inadimplencia />);
    await screen.findByText('Gabriela Prado');

    fireEvent.click(screen.getByTitle('Acionamento de Garantia'));
    const dialog = screen.getByRole('dialog', { name: 'Acionamento de Garantia' });
    fireEvent.change(within(dialog).getByLabelText('Tipo de Garantia *'), { target: { value: 'FIADOR' } });
    fireEvent.change(within(dialog).getByLabelText('Valor a Acionar *'), { target: { value: '150000' } });
    fireEvent.change(within(dialog).getByLabelText('Motivo do Acionamento'), {
      target: { value: 'Três parcelas em atraso' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Acionar Garantia' }));

    await waitFor(() => expect(mocks.activateGuarantee).toHaveBeenCalledTimes(1));
    expect(mocks.activateGuarantee).toHaveBeenCalledWith('col-1', {
      type: 'FIADOR',
      amount: 1500,
      reason: 'Três parcelas em atraso',
    });
    expect(mocks.success).toHaveBeenCalledWith('Garantia acionada com sucesso!');
  });

  it('registra ação de cobrança sem enviar user_id', async () => {
    mocks.addAction.mockResolvedValue(
      collection({ actions: [{ date: '2026-10-10T12:00:00Z', type: 'Ligação Telefônica', description: 'Sem resposta', user_id: '' }] }),
    );
    render(<Inadimplencia />);
    await screen.findByText('Gabriela Prado');

    fireEvent.click(screen.getByTitle('Procedimento de Cobrança'));
    const dialog = screen.getByRole('dialog', { name: 'Procedimento de Cobrança' });
    fireEvent.change(within(dialog).getByLabelText('Resposta/Retorno *'), { target: { value: 'Sem resposta' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Registrar Procedimento' }));

    await waitFor(() => expect(mocks.addAction).toHaveBeenCalledTimes(1));
    expect(mocks.addAction).toHaveBeenCalledWith('col-1', {
      type: 'Ligação Telefônica',
      description: 'Sem resposta',
    });
    expect(mocks.addAction.mock.calls[0][1]).not.toHaveProperty('user_id');
  });

  it('esconde as ações de escrita sem charges:write e explica a rescisão sem contracts:write', async () => {
    mocks.canWrite = false;
    mocks.canTerminate = false;
    render(<Inadimplencia />);
    await screen.findByText('Gabriela Prado');

    expect(screen.queryByTitle('Procedimento de Cobrança')).not.toBeInTheDocument();
    expect(screen.queryByTitle('Negociação de Dívida')).not.toBeInTheDocument();
    expect(screen.queryByTitle('Acionamento de Garantia')).not.toBeInTheDocument();
    expect(screen.queryByTitle('Processo Judicial')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Processar Inadimplência' })).not.toBeInTheDocument();

    const rescisao = screen.getByTitle('Seu perfil não tem permissão para encerrar contratos (contracts:write)');
    expect(rescisao).toBeDisabled();
    expect(screen.getByText(/somente leitura/)).toBeInTheDocument();
  });

  it('filtra de verdade por aba e pagina com limit/offset do servidor', async () => {
    mocks.listPage.mockResolvedValue(page([collection()]));
    render(<Inadimplencia />);
    await screen.findByText('Gabriela Prado');
    expect(mocks.listPage).toHaveBeenLastCalledWith({ status: undefined, limit: 20, offset: 0 });

    fireEvent.click(screen.getByRole('tab', { name: 'Judicial' }));
    await waitFor(() =>
      expect(mocks.listPage).toHaveBeenLastCalledWith({ status: 'JUDICIAL', limit: 20, offset: 0 }),
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Garantias' }));
    await waitFor(() =>
      expect(mocks.listPage).toHaveBeenLastCalledWith({ status: 'GUARANTEE_ACTIVATED', limit: 20, offset: 0 }),
    );

    mocks.listPage.mockResolvedValue({ ...page([collection()]), totalPages: 3, total: 45 });
    fireEvent.click(screen.getByRole('tab', { name: 'Cobrança' }));
    await waitFor(() =>
      expect(mocks.listPage).toHaveBeenLastCalledWith({ status: 'ACTIVE', limit: 20, offset: 0 }),
    );
    fireEvent.click(screen.getByTitle('Próxima página'));
    await waitFor(() =>
      expect(mocks.listPage).toHaveBeenLastCalledWith({ status: 'ACTIVE', limit: 20, offset: 20 }),
    );
  });
});
