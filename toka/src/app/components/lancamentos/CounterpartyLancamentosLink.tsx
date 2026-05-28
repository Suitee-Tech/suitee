import { Link } from "react-router";
import { Inbox, User, Building2, Briefcase, Crown, Home } from "lucide-react";
import { clsx } from "clsx";

import type { CounterpartyKind } from "../../lib/lancamentos/types";

// Chip reusável que leva o usuário à Inbox de Lançamentos pré-filtrada
// pela contraparte clicada. Drop-in em LeadDetails, Esteira deal,
// detalhe de partner — sem acoplar à fonte de dados.
//
// Dois modos de filtro:
//   - **Counterparty exact**: passar `counterpartyKind + counterpartyId`.
//     Bate contra `Lancamento.counterparty.id` (party_id do tenant,
//     broker_id, recipient_id do royalty). Use quando você tem o ID
//     correto do party/broker/recipient.
//   - **Search term**: passar `searchTerm`. Bate contra label da
//     contraparte e origem (lossy mas útil quando o caller só tem
//     name/displayId, como na header de Lead/Partner). Os dois modos
//     são mutuamente exclusivos — counterparty tem precedência.
//
// A Inbox lê os query params no mount via `initialFiltersFromUrl` e
// respeita a invariante multi-tenant (services filtram por tenant)
// + `partnerships:read` para royalties.

interface CommonProps {
  /** Texto do chip — default: "Ver lançamentos". */
  label?: string;
  /** Sobrescreve o ícone padrão derivado do kind. */
  icon?: typeof Inbox;
  className?: string;
}

type CounterpartyLancamentosLinkProps =
  | (CommonProps & {
      counterpartyKind: CounterpartyKind;
      counterpartyId: string;
      searchTerm?: never;
    })
  | (CommonProps & {
      counterpartyKind?: CounterpartyKind;
      counterpartyId?: never;
      /** Texto livre para o filtro `search` da Inbox (busca por label/id/origem). */
      searchTerm: string;
    });

const KIND_ICON: Record<CounterpartyKind, typeof Inbox> = {
  tenant: User,
  owner: Building2,
  broker: Briefcase,
  partner: Crown,
  external: Home,
  desconhecido: Inbox,
};

export function CounterpartyLancamentosLink(
  props: CounterpartyLancamentosLinkProps,
) {
  const { label, icon, className } = props;
  // Modo counterparty (exact id match) tem precedência sobre search.
  const isExact = "counterpartyId" in props && props.counterpartyId;
  if (!isExact && !props.searchTerm) return null;

  const params = new URLSearchParams();
  let resolvedKind: CounterpartyKind | undefined;
  if (isExact) {
    resolvedKind = props.counterpartyKind;
    params.set("counterparty_kind", props.counterpartyKind);
    params.set("counterparty_id", props.counterpartyId as string);
  } else {
    resolvedKind = props.counterpartyKind;
    params.set("search", props.searchTerm as string);
  }

  const Icon = icon ?? (resolvedKind ? KIND_ICON[resolvedKind] : Inbox);
  const href = `/financeiro/lancamentos?${params.toString()}`;

  return (
    <Link
      to={href}
      className={clsx(
        "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border border-border bg-card text-foreground hover:border-primary hover:text-primary transition-colors",
        className,
      )}
      title="Abrir Inbox de Lançamentos filtrada por esta contraparte"
    >
      <Icon className="w-3.5 h-3.5" aria-hidden="true" />
      {label ?? "Ver lançamentos"}
    </Link>
  );
}
