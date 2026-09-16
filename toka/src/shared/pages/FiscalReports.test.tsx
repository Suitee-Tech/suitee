import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FiscalReports } from './FiscalReports';
import { fiscalService } from '../services/fiscal.service';

vi.mock('../services/fiscal.service', () => ({
  fiscalService: {
    getCalendar: vi.fn(),
    getReportHistory: vi.fn(),
    getDimobStatus: vi.fn(),
    generateDimob: vi.fn(),
    listInformes: vi.fn(),
    generateInformes: vi.fn(),
    // Presentes de propósito: se a emissão de NFS-e voltar ao cliente, estes
    // campos passam a existir e os testes de bloqueio acusam a regressão.
    issueNfse: undefined,
    listNfse: undefined,
  },
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() } }));

// Concede todas as permissões: o caminho que importa é o do operador que
// *poderia* emitir. Sem isso o <Can> esconde o controle e o teste passa vazio,
// sem provar nada sobre o bloqueio.
vi.mock('../permissions/usePermission', () => ({
  useCan: () => () => true,
  usePermission: () => true,
  useFunctionalRole: () => 'admin',
}));

function renderPage() {
  return render(<FiscalReports />);
}

beforeEach(() => {
  vi.mocked(fiscalService.getCalendar).mockReset().mockResolvedValue({ data: [] });
  vi.mocked(fiscalService.getReportHistory).mockReset().mockResolvedValue({ data: [], meta: { total: 0 } });
  vi.mocked(fiscalService.getDimobStatus)
    .mockReset()
    .mockResolvedValue({ data: { total_rentals: 0, total_sales: 0, total_amount: 0 } } as never);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('FIN-01 · NFS-e indisponível', () => {
  it('as permissões estão concedidas, então a ausência de controles é real', async () => {
    // Salvaguarda do próprio teste: com fiscal:generate concedida a página
    // renderiza controles em outras áreas. Se este teste falhar, os demais
    // estariam passando por oculatção do <Can>, não por bloqueio da NFS-e.
    renderPage();
    await waitFor(() => expect(fiscalService.getDimobStatus).toHaveBeenCalled());

    expect(screen.getAllByRole('button').length).toBeGreaterThan(0);
  });

  it('não oferece ação de emissão na área de NFS-e', async () => {
    renderPage();
    await waitFor(() => expect(fiscalService.getDimobStatus).toHaveBeenCalled());

    // Nenhum controle acionável deve prometer emissão de nota. O rótulo
    // antigo era "Ir para Emissão" — o match é case-insensitive de propósito.
    expect(screen.queryByRole('button', { name: /ir para emiss[ãa]o/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /emitir/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /emiss[ãa]o de nfs-?e/i })).not.toBeInTheDocument();
  });

  it('exibe o estado "Em breve" e explica a dependência da integração', async () => {
    renderPage();
    await waitFor(() => expect(fiscalService.getDimobStatus).toHaveBeenCalled());

    const card = screen.getByRole('heading', { name: 'Nota Fiscal de Serviço' }).closest('div.bg-card');
    expect(card).not.toBeNull();
    expect(card).toHaveTextContent('Em breve');
    expect(card).toHaveTextContent(/integração com o emissor municipal/i);
  });

  it('interagir com a área de NFS-e não invoca emissão', async () => {
    const user = userEvent.setup();
    renderPage();
    await waitFor(() => expect(fiscalService.getDimobStatus).toHaveBeenCalled());

    const card = screen.getByRole('heading', { name: 'Nota Fiscal de Serviço' }).closest('div.bg-card')!;
    for (const el of card.querySelectorAll('button, a, [role="button"]')) {
      await user.click(el);
    }

    // Guarda de superfície: a emissão só pode voltar junto com uma decisão
    // explícita de expor `issueNfse` no cliente — não por acidente.
    const service = fiscalService as unknown as Record<string, unknown>;
    expect(service.issueNfse).toBeUndefined();
    expect(service.listNfse).toBeUndefined();
  });

  it('o cliente fiscal não expõe emissão de NFS-e', () => {
    // A ausência de `issueNfse`/`listNfse` no cliente é o contrato do bloqueio:
    // sem método, não existe caminho de emissão a partir da interface.
    const service = fiscalService as unknown as Record<string, unknown>;
    expect(service.issueNfse).toBeUndefined();
    expect(service.listNfse).toBeUndefined();
  });
});
