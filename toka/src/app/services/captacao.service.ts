import api from './api';
import type { CreatePropertyDTO, PropertyDTO } from './property.service';

/**
 * Phase 6.1 — captacao service
 *
 * Wraps the aggregator endpoint `POST /captacao` (Phase 3.4) that creates
 * a Property + owners[] + capturing_brokers[] in a single round-trip and
 * fires `property.captured`. Used by the Iniciar Captação wizard so the
 * front doesn't have to call 3 separate endpoints with manual rollback
 * logic.
 */

export interface CaptacaoOwnerInput {
  owner_id: string;
  owner_type: 'person' | 'company';
  percentage?: number;
}

export interface CaptacaoCapturingBrokerInput {
  broker_id: string;
  creci?: string;
  /**
   * Legacy backend role. Kept for wire compatibility with /captacao and
   * /properties/:id/capturing-brokers. The wizard derives this from
   * brokerage_type via brokerageTypeToLegacyRole.
   */
  role: 'captador' | 'co_captador' | 'visitador' | 'fechamento';
  /**
   * UI-facing categorization used by the wizard's "Equipe e comissões" step.
   * Optional on the wire — older backends ignore the field; newer ones can
   * persist it alongside the legacy role to display the type next to the
   * commission breakdown.
   */
  brokerage_type?: 'captacao' | 'atendimento' | 'visita';
  /**
   * Percentual de comissão (0–100) atribuído a este corretor para esta
   * captação. O somatório recomendado é 100%, mas o backend não impõe.
   */
  commission_pct?: number;
}

export interface CaptacaoRequest {
  property: CreatePropertyDTO;
  owners: CaptacaoOwnerInput[];
  capturing_brokers: CaptacaoCapturingBrokerInput[];
}

class CaptacaoService {
  private readonly baseUrl = '/captacao';

  /** Single-shot captação: persists Property + owners + capturing_brokers
   *  and emits `property.captured`. Returns the populated Property so the
   *  wizard can navigate the user to /imoveis/:id immediately. */
  async criar(req: CaptacaoRequest, idempotencyKey?: string) {
    const headers: Record<string, string> = {};
    if (idempotencyKey) headers['X-Idempotency-Key'] = idempotencyKey;
    return api.post<{ data: PropertyDTO }>(this.baseUrl, req, { headers });
  }
}

export const captacaoService = new CaptacaoService();
