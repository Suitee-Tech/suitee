import { useState } from "react";
import type { PartyDTO, DealType, UpdateDueDiligenceDTO } from "../services/deal.service";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { BadgeCheck, Loader2, Pencil, Save, Shield, XCircle } from "lucide-react";

const statusStyle = (status?: string) => {
  const s = (status ?? "").toUpperCase();
  if (s === "APPROVED") return { icon: BadgeCheck, className: "bg-green-100 text-green-700 border-green-200" };
  if (s === "REJECTED") return { icon: XCircle, className: "bg-status-critical-soft text-status-critical border-status-critical/30" };
  return { icon: Shield, className: "bg-yellow-100 text-yellow-700 border-yellow-200" };
};

export function PartyDueDiligenceCard({
  dealId,
  dealType,
  party,
  onRefresh,
  onUpdatePartyDueDiligence,
}: {
  dealId: string;
  dealType: DealType;
  party: PartyDTO;
  onRefresh: () => Promise<void> | void;
  onUpdatePartyDueDiligence: (dealId: string, partyId: string, data: UpdateDueDiligenceDTO) => Promise<unknown>;
}) {
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState(false);

  const dd = party.due_diligence;
  const { icon: Icon, className } = statusStyle(dd?.status);

  const [scoreSerasa, setScoreSerasa] = useState<string>(dd?.score_serasa != null ? String(dd.score_serasa) : "");
  const [cndStatus, setCndStatus] = useState<string>(dd?.cnd_status ?? "");
  const [legalOpinion, setLegalOpinion] = useState<string>(dd?.legal_opinion ?? "");
  const [status, setStatus] = useState<string>((dd?.status ?? "PENDING").toUpperCase());

  const run = async (data: UpdateDueDiligenceDTO) => {
    setLoading(true);
    try {
      await onUpdatePartyDueDiligence(dealId, party.id, data);
      await onRefresh();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="border border-border rounded-2xl bg-card overflow-hidden">
      <div className="p-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-bold text-foreground truncate">{party.name || party.email || party.id}</div>
          <div className="text-xs text-muted-foreground truncate">{party.email}</div>
          <div className={`inline-flex items-center gap-2 mt-2 px-3 py-1 rounded-full text-xs font-bold border ${className}`}>
            <Icon className="w-4 h-4" />
            <span>{(dd?.status ?? "PENDING").toUpperCase()}</span>
          </div>
        </div>

        <Button size="sm" variant="outline" onClick={() => setEditing((v) => !v)} disabled={loading} className="gap-2">
          <Pencil className="w-4 h-4" />
          Editar
        </Button>
      </div>

      <div className="px-4 pb-4 grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
        <div className="px-3 py-2 rounded-xl bg-muted flex items-center justify-between">
          <span className="text-muted-foreground">Score</span>
          <span className="font-semibold text-foreground">{dd?.score_serasa ?? "—"}</span>
        </div>
        <div className="px-3 py-2 rounded-xl bg-muted flex items-center justify-between">
          <span className="text-muted-foreground">CND</span>
          <span className="font-semibold text-foreground">{dd?.cnd_status ?? "—"}</span>
        </div>
        <div className="px-3 py-2 rounded-xl bg-muted flex items-center justify-between">
          <span className="text-muted-foreground">Parecer</span>
          <span className="font-semibold text-foreground truncate">{dd?.legal_opinion ?? "—"}</span>
        </div>
      </div>

      {editing && (
        <div className="px-4 pb-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-muted-foreground">Status</div>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              >
                <option value="PENDING">Pendente</option>
                <option value="APPROVED">Aprovado</option>
                <option value="REJECTED">Reprovado</option>
              </select>
            </div>
            <div className="space-y-1">
              <div className="text-xs font-semibold text-muted-foreground">Score Serasa</div>
              <Input value={scoreSerasa} onChange={(e) => setScoreSerasa(e.target.value)} placeholder="Ex: 750" />
            </div>
          </div>
          <div className="space-y-1">
            <div className="text-xs font-semibold text-muted-foreground">CND</div>
            <Input value={cndStatus} onChange={(e) => setCndStatus(e.target.value)} placeholder="Ex: NEGATIVA" />
          </div>
          <div className="space-y-1">
            <div className="text-xs font-semibold text-muted-foreground">Parecer jurídico</div>
            <Textarea value={legalOpinion} onChange={(e) => setLegalOpinion(e.target.value)} rows={3} placeholder="Descreva o parecer..." />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setEditing(false)} disabled={loading}>
              Cancelar
            </Button>
            <Button
              onClick={() => {
                const n = scoreSerasa.trim() ? Number(scoreSerasa.trim()) : undefined;
                run({
                  score_serasa: Number.isFinite(n as any) ? (n as number) : undefined,
                  cnd_status: cndStatus.trim() || undefined,
                  legal_opinion: legalOpinion.trim() || undefined,
                  status,
                });
                setEditing(false);
              }}
              disabled={loading}
              className="gap-2"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Salvar
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
