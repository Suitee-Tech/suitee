import { brokerService, type BrokerDTO } from "../services/broker.service";
import { unwrapApiData } from "../services/api";

const BROKER_LIST_CAP = 2000;

/**
 * Carrega corretores por ID priorizando a listagem do tenant (`GET /brokers`),
 * evitando chamadas especulativas a `GET /brokers/:id` que geram 404 (ex.: IDs
 * de usuário de autenticação ou corretores removidos) ou 403 sem `brokers:read`.
 * Só consulta `GET /brokers/:id` quando a listagem falha ou atinge o limite de paginação.
 */
export async function resolveBrokersByIds(
  ids: Iterable<string>,
  existing: Record<string, BrokerDTO> = {},
): Promise<Record<string, BrokerDTO>> {
  const uniqueIds = Array.from(new Set(Array.from(ids).filter((id) => typeof id === "string" && id.trim().length > 0)));
  if (uniqueIds.length === 0) return {};

  const resolved: Record<string, BrokerDTO> = {};
  let listSucceeded = false;
  let listTruncated = false;

  if (typeof brokerService?.getAll === "function") {
    try {
      const listRes = await brokerService.getAll();
      const all = unwrapApiData<BrokerDTO[]>(listRes) ?? [];
      listSucceeded = true;
      listTruncated = all.length >= BROKER_LIST_CAP;
      const byId = new Map(all.map((item) => [item.id, item]));
      for (const id of uniqueIds) {
        const match = byId.get(id);
        if (match) resolved[id] = match;
      }
    } catch {
      listSucceeded = false;
    }
  }

  const missingIds = uniqueIds.filter(
    (id) => !resolved[id] && (!existing[id] || !existing[id].phone || !existing[id].creci),
  );
  if ((!listSucceeded || listTruncated) && missingIds.length > 0 && typeof brokerService?.getById === "function") {
    await Promise.all(
      missingIds.map(async (id) => {
        try {
          const res = await brokerService.getById(id);
          const data = unwrapApiData<BrokerDTO>(res);
          if (data) resolved[id] = data;
        } catch {
          // corretor ausente ou sem permissão — mantém fallback existente
        }
      }),
    );
  }

  return resolved;
}
