import { brokerService, type BrokerDTO } from "../services/broker.service";
import { unwrapApiData } from "../services/api";

/**
 * Carrega corretores por ID com fallback para listagem do tenant (`GET /brokers`),
 * garantindo acesso a nome, e-mail, telefone e CRECI mesmo quando o usuário não
 * possui a permissão `brokers:read` exigida por `GET /brokers/:id`.
 */
export async function resolveBrokersByIds(
  ids: Iterable<string>,
  existing: Record<string, BrokerDTO> = {},
): Promise<Record<string, BrokerDTO>> {
  const uniqueIds = Array.from(new Set(Array.from(ids).filter((id) => typeof id === "string" && id.trim().length > 0)));
  if (uniqueIds.length === 0) return {};

  const resolved: Record<string, BrokerDTO> = {};
  const unresolved: string[] = [];

  if (typeof brokerService?.getById === "function") {
    await Promise.all(
      uniqueIds.map(async (id) => {
        try {
          const res = await brokerService.getById(id);
          const data = unwrapApiData<BrokerDTO>(res);
          if (data) {
            resolved[id] = data;
          } else {
            unresolved.push(id);
          }
        } catch {
          unresolved.push(id);
        }
      }),
    );
  } else {
    unresolved.push(...uniqueIds);
  }

  const stillMissing = unresolved.filter((id) => !existing[id] || !existing[id].phone || !existing[id].creci);
  if (stillMissing.length > 0 && typeof brokerService?.getAll === "function") {
    try {
      const listRes = await brokerService.getAll();
      const all = unwrapApiData<BrokerDTO[]>(listRes) ?? [];
      const byId = new Map(all.map((item) => [item.id, item]));
      for (const id of stillMissing) {
        const match = byId.get(id);
        if (match) resolved[id] = match;
      }
    } catch {
      // mantém os resultados já obtidos via getById
    }
  }

  return resolved;
}
