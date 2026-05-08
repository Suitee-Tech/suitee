import { useState } from "react";
import { Briefcase, CheckCircle, CheckCircle2, Clock, ShieldCheck, UserCheck } from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { flags } from "../../config/flags";
import { PartyDueDiligenceCard } from "../PartyDueDiligenceCard";
import { dealService, DealDTO } from "../../services/deal.service";

export function AnalysisTab({ dealDetails, onRefresh }: { dealDetails: DealDTO | null; onRefresh: () => void }) {
  const dd = dealDetails?.due_diligence;
  const parties = dealDetails?.parties ?? [];

  if (dealDetails && flags.multiPartyUI && parties.length > 0) {
    const relevant = parties.filter((p) => p.role !== "witness");
    const roleOptionLabel: Record<string, string> = {
      tenant: "Inquilino",
      buyer: "Comprador",
      owner: "Proprietário",
      guarantor: "Fiador/Avalista",
      witness: "Testemunha",
      spouse: "Cônjuge",
      attorney: "Procurador",
      legal_representative: "Representante legal",
      guardian: "Tutor",
      curator: "Curador",
    };
    const order = (dealDetails.type === "SALE"
      ? (["buyer", "owner", "guarantor", "spouse", "attorney", "legal_representative", "guardian", "curator"] as const)
      : (["tenant", "owner", "guarantor", "spouse", "attorney", "legal_representative", "guardian", "curator"] as const)) as unknown as string[];
    const byRole: Record<string, typeof relevant> = {};
    for (const p of relevant) byRole[p.role] = [...(byRole[p.role] ?? []), p];
    return (
      <div className="space-y-4">
        <div className="bg-card p-5 rounded-2xl border border-border shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-bold text-foreground">Due Diligence (Agregado)</h3>
              <p className="text-xs text-muted-foreground">Status derivado das análises por parte.</p>
            </div>
            <span className="text-xs px-2 py-1 rounded font-bold bg-muted text-foreground border border-border">
              {(dd?.status ?? "PENDING").toUpperCase()}
            </span>
          </div>
        </div>

        <div className="space-y-4">
          {order.map((role) => {
            const items = byRole[role] ?? [];
            if (items.length === 0) return null;
            return (
              <div key={role} className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold text-foreground">{roleOptionLabel[role] ?? role}</h4>
                  <div className="text-xs text-muted-foreground">{items.length}</div>
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {items.map((p) => (
                    <PartyDueDiligenceCard key={p.id} dealId={dealDetails.id} dealType={dealDetails.type} party={p} onRefresh={onRefresh} />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  const [editing, setEditing] = useState(false);
  const [scoreSerasa, setScoreSerasa] = useState(dd?.score_serasa != null ? String(dd.score_serasa) : "");
  const [cndStatus, setCndStatus] = useState(dd?.cnd_status ?? "");
  const [legalOpinion, setLegalOpinion] = useState(dd?.legal_opinion ?? "");
  const [status, setStatus] = useState((dd?.status ?? "PENDING").toUpperCase());

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-card p-5 rounded-2xl border border-border shadow-sm">
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-bold text-foreground flex items-center gap-2">
              <UserCheck className="w-5 h-5 text-primary-600" />
              Consulta CPF/CNPJ
            </h3>
            <button
              onClick={() => setEditing((v) => !v)}
              className="text-xs text-primary-600 font-bold bg-primary-50 px-2 py-1 rounded hover:bg-primary-100"
            >
              {editing ? "Fechar" : "Editar"}
            </button>
          </div>

          {dd?.score_serasa ? (
            <div className="p-4 bg-status-ok-soft border border-status-ok/20 rounded-xl mb-3">
              <div className="flex items-center gap-2 mb-1">
                <CheckCircle2 className="w-5 h-5 text-status-ok" />
                <span className="font-bold text-status-ok">Nada Consta (Serasa / SPC)</span>
              </div>
              <p className="text-xs text-status-ok">Score: {dd.score_serasa} (Excelente). Sem restrições financeiras.</p>
            </div>
          ) : (
            <div className="p-4 bg-muted border border-border rounded-xl mb-3 text-center">
              <p className="text-sm text-muted-foreground">Nenhuma análise realizada.</p>
            </div>
          )}

          {editing && dealDetails && (
            <div className="space-y-3 mt-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-muted-foreground">Status</div>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                    className="w-full px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                  >
                    <option value="PENDING">Pendente</option>
                    <option value="APPROVED">Aprovado</option>
                    <option value="REJECTED">Reprovado</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-muted-foreground">Score Serasa</div>
                  <input
                    value={scoreSerasa}
                    onChange={(e) => setScoreSerasa(e.target.value)}
                    placeholder="Ex: 750"
                    className="w-full px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <div className="text-xs font-semibold text-muted-foreground">CND</div>
                <input
                  value={cndStatus}
                  onChange={(e) => setCndStatus(e.target.value)}
                  placeholder="Ex: OK / PENDENTE"
                  className="w-full px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                />
              </div>
              <div className="space-y-1">
                <div className="text-xs font-semibold text-muted-foreground">Parecer jurídico</div>
                <textarea
                  value={legalOpinion}
                  onChange={(e) => setLegalOpinion(e.target.value)}
                  rows={3}
                  placeholder="Descreva o parecer..."
                  className="w-full px-3 py-2 bg-card border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button onClick={() => setEditing(false)} className="px-3 py-2 text-xs font-bold text-muted-foreground hover:bg-muted rounded-lg">
                  Cancelar
                </button>
                <button
                  onClick={async () => {
                    try {
                      const n = scoreSerasa.trim() ? Number(scoreSerasa.trim()) : undefined;
                      await dealService.updateDueDiligence(dealDetails.id, {
                        score_serasa: Number.isFinite(n as any) ? (n as number) : undefined,
                        cnd_status: cndStatus.trim() || undefined,
                        legal_opinion: legalOpinion.trim() || undefined,
                        status,
                      });
                      toast.success("Análise atualizada!");
                      setEditing(false);
                      onRefresh();
                    } catch (error) {
                      console.error(error);
                      toast.error("Erro ao atualizar análise.");
                    }
                  }}
                  className="px-3 py-2 text-xs font-bold text-white bg-primary-600 hover:bg-primary-700 rounded-lg"
                >
                  Salvar
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="bg-card p-5 rounded-2xl border border-border shadow-sm">
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-bold text-foreground flex items-center gap-2">
              <Briefcase className="w-5 h-5 text-primary-600" />
              Certidões (Despachante)
            </h3>
            <span
              className={clsx(
                "text-xs px-2 py-1 rounded font-bold",
                dd?.cnd_status === "OK" ? "bg-status-ok-soft text-status-ok" : "bg-status-warning-soft text-status-warning",
              )}
            >
              {dd?.cnd_status === "OK" ? "Concluído" : "Pendente"}
            </span>
          </div>
          <div className="space-y-2">
            <div className="flex justify-between items-center text-sm border-b border-border pb-1">
              <span className="text-muted-foreground">CND Federal</span>
              <span className={clsx("font-bold text-xs flex items-center gap-1", dd?.cnd_status === "OK" ? "text-status-ok" : "text-muted-foreground")}>
                {dd?.cnd_status === "OK" ? (
                  <>
                    <CheckCircle className="w-3 h-3" /> Emitida
                  </>
                ) : (
                  <>
                    <Clock className="w-3 h-3" /> Aguardando
                  </>
                )}
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="bg-foreground p-5 rounded-2xl shadow-sm text-white">
        <div className="flex justify-between items-center mb-3">
          <h3 className="font-bold flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-primary-400" />
            Parecer Jurídico
          </h3>
          <span
            className={clsx(
              "text-xs px-2 py-1 rounded font-bold border",
              dd?.status === "APPROVED" ? "bg-status-ok/20 text-status-ok border-status-ok/30" : "bg-foreground/85 text-muted-foreground border-foreground/25",
            )}
          >
            {dd?.status === "APPROVED" ? "Viável" : "Pendente"}
          </span>
        </div>
        <p className="text-sm text-muted-foreground/60">{dd?.legal_opinion || "Aguardando análise jurídica..."}</p>
      </div>
    </div>
  );
}

