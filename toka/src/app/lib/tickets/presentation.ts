import type { VariantProps } from "class-variance-authority";

import type { badgeVariants } from "../../components/ui/badge";

type BadgeVariant = VariantProps<typeof badgeVariants>["variant"];

export const ticketStatusLabel = (status?: string) => {
  const s = (status || "").toLowerCase();
  if (s === "open") return "Aberto";
  if (s === "assigned") return "Atribuído";
  if (s === "in_progress") return "Em andamento";
  if (s === "awaiting_client") return "Aguardando cliente";
  if (s === "resolved") return "Resolvido";
  if (s === "closed") return "Fechado";
  return status || "-";
};

export const ticketPriorityLabel = (priority?: string) => {
  const p = (priority || "").toLowerCase();
  if (p === "urgent") return "Urgente";
  if (p === "high") return "Alta";
  if (p === "medium") return "Média";
  if (p === "low") return "Baixa";
  return priority || "-";
};

export const badgeVariantForTicketPriority = (priority?: string): BadgeVariant => {
  const p = (priority || "").toLowerCase();
  if (p === "urgent") return "destructive";
  if (p === "high") return "default";
  if (p === "medium") return "secondary";
  if (p === "low") return "outline";
  return "outline";
};

export const badgeVariantForTicketStatus = (status?: string): BadgeVariant => {
  const s = (status || "").toLowerCase();
  if (s === "open" || s === "assigned" || s === "in_progress") return "default";
  if (s === "awaiting_client") return "secondary";
  if (s === "resolved" || s === "closed") return "outline";
  return "outline";
};

