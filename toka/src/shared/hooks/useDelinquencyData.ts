import { useCallback, useEffect, useState } from 'react';
import {
  collectionService,
  type Collection,
  type CollectionStatus,
} from '../services/collection.service';
import { delinquencyService, type DelinquencyDashboard } from '../services/delinquency.service';
import { serverMessage } from '../lib/serverMessage';
import { useRequestScopeGuard } from './useRequestScopeGuard';

const OVERVIEW_FALLBACK = 'Não foi possível carregar os indicadores de inadimplência.';
const PAGE_FALLBACK = 'Não foi possível carregar os casos de inadimplência.';

export const EMPTY_DASHBOARD: DelinquencyDashboard = {
  stats: null,
  aging_report: null,
  collection_stats: null,
};

/**
 * Indicadores de inadimplência vindos do SERVIDOR (`GET /delinquency/dashboard`:
 * stats + aging_report + collection_stats). Nenhum KPI é derivado da lista
 * paginada nem do termo de busca — por isso o número não muda quando o usuário
 * filtra a tabela.
 */
export function useDelinquencyOverview(enabled = true) {
  const beginScopedRequest = useRequestScopeGuard('delinquency-overview');
  const [dashboard, setDashboard] = useState<DelinquencyDashboard>(EMPTY_DASHBOARD);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    const isCurrent = beginScopedRequest();
    setLoading(true);
    setError(null);
    void delinquencyService.getDashboard().then(
      (data) => {
        if (!isCurrent()) return;
        setDashboard(data ?? EMPTY_DASHBOARD);
        setLoading(false);
      },
      (err) => {
        if (!isCurrent()) return;
        setError(serverMessage(err, OVERVIEW_FALLBACK));
        setLoading(false);
      },
    );
  }, [beginScopedRequest, enabled, attempt]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);

  return { dashboard, loading, error, reload };
}

export type CollectionsPageState = {
  items: Collection[];
  total: number;
  totalPages: number;
  loading: boolean;
  error: string | null;
  reload: () => void;
  replace: (collection: Collection) => void;
};

/**
 * Uma página real de casos (`GET /collections?limit&offset&status`), com o
 * `total` e o `totalPages` informados pelo servidor. O filtro de status é
 * aplicado NO SERVIDOR — é o que faz as abas Cobrança/Garantias/Judicial
 * filtrarem de verdade em vez de só trocarem o rótulo.
 */
export function useCollectionsPage(params: {
  status?: CollectionStatus;
  page: number;
  pageSize: number;
  enabled?: boolean;
}): CollectionsPageState {
  const { status, page, pageSize, enabled = true } = params;
  const beginScopedRequest = useRequestScopeGuard(`${status ?? 'ALL'}:${page}:${pageSize}`);
  const [items, setItems] = useState<Collection[]>([]);
  const [meta, setMeta] = useState({ total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    const isCurrent = beginScopedRequest();
    setLoading(true);
    setError(null);
    void collectionService
      .listPage({ status, limit: pageSize, offset: (page - 1) * pageSize })
      .then(
        (result) => {
          if (!isCurrent()) return;
          setItems(result.items);
          // A página exibida é a SOLICITADA (`offset`), não o eco do servidor:
          // misturar as duas fazia "Próxima" pular páginas.
          setMeta({ total: result.total, totalPages: result.totalPages });
          setLoading(false);
        },
        (err) => {
          if (!isCurrent()) return;
          setError(serverMessage(err, PAGE_FALLBACK));
          setItems([]);
          setLoading(false);
        },
      );
  }, [attempt, beginScopedRequest, enabled, page, pageSize, status]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);

  /** Substitui o caso pelo estado que o SERVIDOR devolveu após uma mutação. */
  const replace = useCallback((collection: Collection) => {
    setItems((prev) => prev.map((item) => (item.id === collection.id ? collection : item)));
  }, []);

  return {
    items,
    total: meta.total,
    totalPages: meta.totalPages,
    loading,
    error,
    reload,
    replace,
  };
}

/**
 * Caso completo (`GET /collections/:id`), com `actions[]`, `guarantee`,
 * `judicial` e `charge_ids` — é a fonte do painel de detalhe, não a linha
 * resumida da tabela.
 */
export function useCollectionCase(id: string | null, enabled = true) {
  const beginScopedRequest = useRequestScopeGuard(id ?? '');
  const [collection, setCollection] = useState<Collection | null>(null);
  const [loading, setLoading] = useState(Boolean(id));
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!id || !enabled) {
      setCollection(null);
      setLoading(false);
      setError(null);
      return;
    }
    const isCurrent = beginScopedRequest();
    setLoading(true);
    setError(null);
    void collectionService.getById(id).then(
      (data) => {
        if (!isCurrent()) return;
        setCollection(data);
        setLoading(false);
      },
      (err) => {
        if (!isCurrent()) return;
        setError(serverMessage(err, 'Não foi possível carregar o caso de cobrança.'));
        setCollection(null);
        setLoading(false);
      },
    );
  }, [attempt, beginScopedRequest, enabled, id]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);

  return { collection, loading, error, reload, setCollection };
}
