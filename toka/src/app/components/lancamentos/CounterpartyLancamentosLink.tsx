import { Link } from "react-router";
import { Inbox, User, Building2, Briefcase, Crown, Home } from "lucide-react";
import { clsx } from "clsx";

import type { CounterpartyKind } from "../../lib/lancamentos/types";

// Chip reusável que leva o usuário à Inbox de Lançamentos pré-filtrada
// pela contraparte clicada. Drop-in em LeadDetails, Esteira deal,
// detalhe de partner — sem acoplar à fonte de dados (basta passar o
// id e o kind). A Inbox lê os query params no mount e aplica via
// `applyFilters`. Mantém a invariante multi-tenant: o backend já filtra
// por tenant, e a Inbox respeita `partnerships:read` para royalties.

interface CounterpartyLancamentosLinkProps {
  counterpartyKind: CounterpartyKind;
  counterpartyId: string;
  /** Texto do chip — recomendado "ver lançamentos" ou contagem dinâmica. */
  label?: string;
  /** Sobrescreve o ícone padrão derivado do kind. */
  icon?: typeof Inbox;
  className?: string;
}

const KIND_ICON: Record<CounterpartyKind, typeof Inbox> = {
  tenant: User,
  owner: Building2,
  broker: Briefcase,
  partner: Crown,
  external: Home,
  desconhecido: Inbox,
};

export function CounterpartyLancamentosLink({
  counterpartyKind,
  counterpartyId,
  label,
  icon,
  className,
}: CounterpartyLancamentosLinkProps) {
  if (!counterpartyId) return null;
  const Icon = icon ?? KIND_ICON[counterpartyKind];
  const params = new URLSearchParams({
    counterparty_kind: counterpartyKind,
    counterparty_id: counterpartyId,
  });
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
