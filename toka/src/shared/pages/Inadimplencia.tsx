import { useCallback, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import { useFocusMode } from '../context/FocusModeContext';
import { useIsMobile } from '../ui/use-mobile';
import { Button } from '../ui/button';
import { usePermission } from '../permissions/usePermission';
import { serverMessage } from '../lib/serverMessage';
import { delinquencyService } from '../services/delinquency.service';
import type { Collection } from '../services/collection.service';
import { useCollectionsPage, useDelinquencyOverview } from '../hooks/useDelinquencyData';
import { CollectionsTable, type CasePanelKind } from '../components/delinquency/CollectionsTable';
import { DelinquencyKpis } from '../components/delinquency/DelinquencyKpis';
import { ProcedurePanel } from '../components/delinquency/ProcedurePanel';
import { AgreementPanel } from '../components/delinquency/AgreementPanel';
import { GuaranteePanel } from '../components/delinquency/GuaranteePanel';
import { JudicialPanel } from '../components/delinquency/JudicialPanel';
import { TerminationPanel } from '../components/delinquency/TerminationPanel';
import { tabStatus, type DelinquencyTab } from '../components/delinquency/delinquencyUi';

const PAGE_SIZE = 20;

const EMPTY_MESSAGES: Record<DelinquencyTab, string> = {
  inadimplentes: 'Nenhum caso de inadimplência encontrado.',
  cobranca: 'Nenhum caso em cobrança ativa.',
  garantias: 'Nenhum caso com garantia acionada.',
  judicial: 'Nenhum caso em processo judicial.',
};

/**
 * Gestão de Inadimplência.
 *
 * Fontes de verdade: KPIs de `GET /delinquency/dashboard` (nunca somados a
 * partir da lista), casos de `GET /collections` com paginação real e o caso
 * completo (timeline/garantia/judicial) de `GET /collections/:id`. As mutações
 * usam os endpoints do domínio (`/actions`, `/agreement`, `/judicial`,
 * `/judicial/outcome`, `/guarantee`, `/guarantee/status`) e erros 4xx/5xx
 * aparecem com a mensagem do servidor.
 */
export function Inadimplencia() {
  const { focusMode } = useFocusMode();
  const isMobile = useIsMobile();
  const canWrite = usePermission('charges:write');
  const canTerminate = usePermission('contracts:write');

  const [tab, setTab] = useState<DelinquencyTab>('inadimplentes');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Collection | null>(null);
  const [panel, setPanel] = useState<CasePanelKind | null>(null);
  const [processing, setProcessing] = useState(false);

  const overview = useDelinquencyOverview();
  const list = useCollectionsPage({ status: tabStatus(tab), page, pageSize: PAGE_SIZE });

  const changeTab = useCallback((next: DelinquencyTab) => {
    setTab(next);
    setPage(1);
    setSearch('');
  }, []);

  const openPanel = useCallback((kind: CasePanelKind, collection: Collection) => {
    setSelected(collection);
    setPanel(kind);
  }, []);

  const closePanel = useCallback(() => setPanel(null), []);

  const handleSaved = useCallback(
    (updated: Collection) => {
      list.replace(updated);
      setSelected((current) => (current && current.id === updated.id ? updated : current));
      overview.reload();
    },
    [list, overview],
  );

  const handleProcess = useCallback(async () => {
    setProcessing(true);
    try {
      const result = await delinquencyService.process();
      toast.success(
        'Processamento concluído: ' +
          `${result.collections_created ?? 0} caso(s) criado(s), ` +
          `${result.collections_updated ?? 0} atualizado(s), ` +
          `${result.charges_marked_overdue ?? 0} cobrança(s) marcada(s) em atraso.`,
      );
      overview.reload();
      list.reload();
    } catch (err) {
      toast.error(serverMessage(err, 'Erro ao processar a inadimplência manualmente.'));
    } finally {
      setProcessing(false);
    }
  }, [list, overview]);

  return (
    <div className="flex flex-col h-full bg-muted/50 font-sans relative overflow-hidden">
      <div className="flex-none px-6 lg:px-8 py-6 border-b border-border bg-card sticky top-0 z-10">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h1 className="text-3xl font-bold text-foreground tracking-tight">Gestão de Inadimplência</h1>
            <p className="text-sm text-muted-foreground mt-1">
              Cobranças, garantias e processos judiciais com dados do servidor
            </p>
          </div>
          {canWrite ? (
            <Button onClick={handleProcess} loading={processing} loadingText="Processando...">
              Processar Inadimplência
            </Button>
          ) : (
            <p className="text-sm text-muted-foreground">
              Seu perfil não tem <strong>charges:write</strong>: a tela está em modo somente leitura.
            </p>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-6 lg:p-8 space-y-8">
        <AnimatePresence>
          {!focusMode && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.3, ease: 'easeInOut' }}
            >
              <DelinquencyKpis
                dashboard={overview.dashboard}
                loading={overview.loading}
                error={overview.error}
                onReload={overview.reload}
              />
            </motion.div>
          )}
        </AnimatePresence>

        <CollectionsTable
          tab={tab}
          onTabChange={changeTab}
          items={list.items}
          loading={list.loading}
          error={list.error}
          onReload={list.reload}
          total={list.total}
          page={page}
          totalPages={list.totalPages}
          isMobile={isMobile}
          search={search}
          onSearchChange={setSearch}
          onPageChange={setPage}
          canWrite={canWrite}
          canTerminate={canTerminate}
          onAction={openPanel}
          emptyMessage={EMPTY_MESSAGES[tab]}
        />
      </div>

      <ProcedurePanel
        open={panel === 'procedimento'}
        collection={selected}
        canWrite={canWrite}
        onClose={closePanel}
        onSaved={handleSaved}
      />
      <AgreementPanel
        open={panel === 'acordo'}
        collection={selected}
        canWrite={canWrite}
        onClose={closePanel}
        onSaved={handleSaved}
      />
      <GuaranteePanel
        open={panel === 'garantia'}
        collection={selected}
        canWrite={canWrite}
        onClose={closePanel}
        onSaved={handleSaved}
      />
      <JudicialPanel
        open={panel === 'judicial'}
        collection={selected}
        canWrite={canWrite}
        onClose={closePanel}
        onSaved={handleSaved}
      />
      <TerminationPanel
        open={panel === 'rescisao'}
        collection={selected}
        canTerminate={canTerminate}
        canResolveCase={canWrite}
        onClose={closePanel}
        onSaved={handleSaved}
      />
    </div>
  );
}
