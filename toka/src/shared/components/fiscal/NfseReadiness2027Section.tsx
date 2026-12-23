import { useState } from "react";
import { AlertTriangle, CheckCircle2, FileWarning, Info, ReceiptText, Users } from "lucide-react";
import { clsx } from "clsx";
import type { NfseReadiness2027DTO } from "../../services/fiscal.service";

type ReadinessTab = "contracts" | "charges" | "pf" | "codes";

function formatCurrency(value: number): string {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function NfseReadiness2027Section({
  report,
  loading,
}: {
  report: NfseReadiness2027DTO | null;
  loading: boolean;
}) {
  const [tab, setTab] = useState<ReadinessTab>("contracts");

  if (loading && !report) {
    return (
      <section className="bg-card rounded-2xl border border-border shadow-sm p-6">
        <p className="text-sm text-muted-foreground">Carregando diagnóstico de preparação para 2027...</p>
      </section>
    );
  }

  if (!report) return null;

  const { summary } = report;
  const pfAttentionCount = summary.pf_owners_above_threshold + summary.pf_owners_approaching;

  return (
    <section
      aria-label="Preparação NFS-e 2027 (Locação)"
      className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden"
    >
      <div className="p-6 border-b border-border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <ReceiptText className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-foreground">
              Preparação NFS-e de Locação 2027
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Vigência em 01/01/2027 · Ato Conjunto RFB/CGIBS nº 7/2026 · Grupo 99.03 (sem destaque de ISSQN)
            </p>
          </div>
        </div>
        <span className="self-start sm:self-center shrink-0 rounded-full border border-border bg-muted px-2.5 py-1 text-micro font-semibold text-muted-foreground">
          Ano-base {report.year}
        </span>
      </div>

      <div className="p-6 space-y-5">
        {report.warnings && report.warnings.length > 0 && (
          <div
            role="status"
            className="rounded-xl border border-status-warning/30 bg-status-warning-soft px-4 py-3 text-xs text-status-warning space-y-1"
          >
            {report.warnings.map((w) => (
              <p key={w} className="flex items-start gap-2">
                <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                <span>{w}</span>
              </p>
            ))}
          </div>
        )}

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-border bg-muted/35 p-3.5">
            <p className="text-micro font-semibold uppercase tracking-wide text-muted-foreground">Sem código 99.03</p>
            <p className={clsx("mt-1 text-xl font-bold tabular-nums", summary.missing_fiscal_code > 0 ? "text-status-warning" : "text-foreground")}>
              {summary.missing_fiscal_code}
            </p>
            <p className="text-micro text-muted-foreground mt-0.5 tabular-nums">
              de {summary.total_rental_contracts} locações
            </p>
          </div>
          <div className="rounded-xl border border-border bg-muted/35 p-3.5">
            <p className="text-micro font-semibold uppercase tracking-wide text-muted-foreground">Mistos c/ ISSQN</p>
            <p className={clsx("mt-1 text-xl font-bold tabular-nums", summary.mixed_service_contracts > 0 ? "text-status-warning" : "text-foreground")}>
              {summary.mixed_service_contracts}
            </p>
            <p className="text-micro text-muted-foreground mt-0.5">exigem separação</p>
          </div>
          <div className="rounded-xl border border-border bg-muted/35 p-3.5">
            <p className="text-micro font-semibold uppercase tracking-wide text-muted-foreground">Cobranças s/ detalhe</p>
            <p className={clsx("mt-1 text-xl font-bold tabular-nums", summary.charges_missing_breakdown > 0 ? "text-status-warning" : "text-foreground")}>
              {summary.charges_missing_breakdown}
            </p>
            <p className="text-micro text-muted-foreground mt-0.5">art. 256, II (reembolsos)</p>
          </div>
          <div className="rounded-xl border border-border bg-muted/35 p-3.5">
            <p className="text-micro font-semibold uppercase tracking-wide text-muted-foreground">Proprietários PF</p>
            <p className={clsx("mt-1 text-xl font-bold tabular-nums", pfAttentionCount > 0 ? "text-status-warning" : "text-foreground")}>
              {pfAttentionCount}
            </p>
            <p className="text-micro text-muted-foreground mt-0.5 tabular-nums">
              {summary.pf_owners_above_threshold} acima · {summary.pf_owners_approaching} próximos
            </p>
          </div>
        </div>

        <div className="flex gap-1 overflow-x-auto rounded-xl bg-muted/50 p-1">
          {([
            { id: "contracts" as ReadinessTab, label: `Contratos (${report.rental_contracts.length})` },
            { id: "charges" as ReadinessTab, label: `Cobranças (${summary.charges_missing_breakdown})` },
            { id: "pf" as ReadinessTab, label: `Proprietários PF (${report.pf_owners_watch.length})` },
            { id: "codes" as ReadinessTab, label: "Tabela 99.03" },
          ]).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={clsx(
                "shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap",
                tab === item.id
                  ? "bg-card text-foreground shadow-sm border border-border"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        {tab === "contracts" && (
          report.rental_contracts.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4 text-center">
              Nenhum contrato de locação ativo/assinado encontrado para {report.year}.
            </p>
          ) : (
            <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
              {report.rental_contracts.map((ctr) => (
                <div key={ctr.contract_id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-card text-sm">
                  <div className="min-w-0 flex-1">
                    <a
                      href={`/contratos/${ctr.contract_id}`}
                      className="font-semibold text-foreground hover:text-primary hover:underline underline-offset-2 truncate block"
                    >
                      {ctr.property_title || ctr.display_id || ctr.contract_id.slice(0, 8)}
                    </a>
                    <p className="text-xs text-muted-foreground truncate">
                      {[ctr.display_id || ctr.contract_id.slice(0, 8), ctr.client].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {ctr.rental_fiscal_code ? (
                      <span className="rounded-md border border-primary/25 bg-primary/10 px-2 py-0.5 font-mono text-micro font-bold text-primary">
                        {ctr.rental_fiscal_code}
                      </span>
                    ) : null}
                    {ctr.status === "ok" ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-status-ok-soft px-2 py-0.5 text-micro font-bold text-status-ok">
                        <CheckCircle2 className="h-3 w-3" /> Classificado
                      </span>
                    ) : ctr.status === "mixed_service" ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-status-warning-soft px-2 py-0.5 text-micro font-bold text-status-warning">
                        <FileWarning className="h-3 w-3" /> Misto c/ ISSQN
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-status-warning-soft px-2 py-0.5 text-micro font-bold text-status-warning">
                        <AlertTriangle className="h-3 w-3" /> Sem código 99.03
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )
        )}

        {tab === "charges" && (
          report.unseparated_charges.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4 text-center">
              Nenhuma cobrança de aluguel pendente de discriminação em {report.year}.
            </p>
          ) : (
            <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
              {report.unseparated_charges.map((ch) => (
                <div key={ch.charge_id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-card text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-foreground truncate">
                      {ch.description || `Cobrança ${ch.reference_month || ch.charge_id.slice(0, 8)}`}
                    </p>
                    <p className="text-xs text-muted-foreground">{ch.reason}</p>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <p className="font-bold text-foreground">{formatCurrency(ch.amount)}</p>
                    {ch.reference_month && <p className="text-micro text-muted-foreground">{ch.reference_month}</p>}
                  </div>
                </div>
              ))}
            </div>
          )
        )}

        {tab === "pf" && (
          report.pf_owners_watch.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4 text-center">
              Nenhum proprietário pessoa física (CPF) com aluguel registrado em {report.year}.
            </p>
          ) : (
            <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
              {report.pf_owners_watch.map((owner) => (
                <div key={owner.owner_id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-card text-sm">
                  <div className="min-w-0 flex-1">
                    <a
                      href={`/leads/${owner.owner_id}`}
                      className="font-semibold text-foreground hover:text-primary hover:underline underline-offset-2 inline-flex items-center gap-1.5"
                    >
                      <Users className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                      <span className="truncate">{owner.owner_name || owner.owner_id.slice(0, 8)}</span>
                    </a>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      CPF {owner.document_masked} · {owner.distinct_properties} {owner.distinct_properties === 1 ? "imóvel" : "imóveis"}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-bold text-foreground tabular-nums">
                      {formatCurrency(owner.annual_gross_rent)}
                    </span>
                    <span
                      className={clsx(
                        "rounded-full px-2 py-0.5 text-micro font-bold whitespace-nowrap",
                        owner.status === "above_threshold"
                          ? "bg-status-critical-soft text-status-critical"
                          : owner.status === "approaching"
                            ? "bg-status-warning-soft text-status-warning"
                            : "bg-status-ok-soft text-status-ok",
                      )}
                    >
                      {owner.status === "above_threshold"
                        ? "Acima do limite"
                        : owner.status === "approaching"
                          ? "Próximo do limite"
                          : "Abaixo do limite"}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )
        )}

        {tab === "codes" && (
          <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
            {report.code_catalog.map((item) => (
              <div key={item.code} className="flex flex-wrap items-start justify-between gap-2 px-4 py-3 bg-card text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-foreground">
                    <span className="font-mono text-primary mr-2">{item.code}</span>
                    {item.label}
                  </p>
                  <p className="text-xs text-muted-foreground mt-0.5">{item.description}</p>
                </div>
                <span className="shrink-0 rounded-md border border-border bg-muted px-2 py-0.5 text-micro font-medium text-muted-foreground">
                  Sem ISSQN
                </span>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-start gap-2 rounded-xl border border-border bg-muted/40 px-3.5 py-2.5 text-xs text-muted-foreground">
          <Info className="h-3.5 w-3.5 mt-0.5 shrink-0" aria-hidden="true" />
          <span>{report.disclaimer}</span>
        </div>
      </div>
    </section>
  );
}
