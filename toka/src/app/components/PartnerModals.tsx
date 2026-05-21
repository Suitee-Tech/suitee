import { useState } from "react";
import { Handshake, History, Loader2, Percent, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "./ui/sheet";
import { Button } from "./ui/button";
import {
  partnershipService,
  type Partnership,
  type PartnershipType,
  type FinancialConfig,
} from "../services/partnership.service";

/**
 * Onda 8 — Parceiros & Franquias action modals.
 *
 * NovoParceiroModal cria uma Partnership via POST /partnerships. O backend
 * modela parceria como vínculo entre empresas já cadastradas, por isso o
 * formulário pede o ID da empresa-alvo (target_id) — nome/logo/localização
 * pertencem à empresa, não ao vínculo.
 *
 * GerenciarAcordoModal expõe a regra financeira (editável), as permissões
 * compartilhadas e o histórico de auditoria do acordo.
 */

const EMPTY_CONFIG: FinancialConfig = {
  royalty_percentage: 0,
  admin_fee: 0,
  commission_split: "",
  transaction_fee: 0,
};

function LabeledInput({
  label,
  value,
  onChange,
  type = "text",
  placeholder,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: "text" | "number";
  placeholder?: string;
  disabled?: boolean;
}) {
  return (
    <div>
      <label className="block text-xs font-medium text-foreground mb-1">{label}</label>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all disabled:opacity-60 disabled:cursor-not-allowed"
      />
    </div>
  );
}

// ============================================================================
// Novo Parceiro
// ============================================================================

interface NovoParceiroModalProps {
  onClose: () => void;
  onCreated: () => void;
}

export function NovoParceiroModal({ onClose, onCreated }: NovoParceiroModalProps) {
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    targetId: "",
    type: "partner" as PartnershipType,
    royaltyPercentage: "",
    adminFee: "",
    commissionSplit: "",
    transactionFee: "",
  });

  const handleSubmit = async () => {
    if (!form.targetId.trim()) {
      toast.error("Informe o ID da empresa parceira.");
      return;
    }
    setSaving(true);
    try {
      await partnershipService.create({
        target_id: form.targetId.trim(),
        type: form.type,
        financial_config: {
          royalty_percentage: Number(form.royaltyPercentage) || 0,
          admin_fee: Number(form.adminFee) || 0,
          commission_split: form.commissionSplit.trim(),
          transaction_fee: Number(form.transactionFee) || 0,
        },
        permissions: [{ scope: "shared_portfolio", access_level: "view" }],
      });
      toast.success("Parceria criada com sucesso.");
      onCreated();
      onClose();
    } catch (error: any) {
      toast.error(error?.response?.data?.message ?? "Não foi possível criar a parceria.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet open onOpenChange={(next) => { if (!next) onClose(); }}>
      <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-lg flex flex-col">
        <div className="bg-card px-6 py-4 border-b border-border flex items-center gap-3 flex-shrink-0 pr-12">
          <div className="p-2 bg-primary-50 text-primary-700 rounded-lg">
            <Handshake className="w-5 h-5" />
          </div>
          <div>
            <SheetTitle className="text-lg font-bold text-foreground">Novo Parceiro</SheetTitle>
            <SheetDescription className="text-sm">Cadastre uma nova parceria ou franquia.</SheetDescription>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          <div>
            <label className="block text-sm font-bold text-foreground mb-2">Tipo *</label>
            <div className="grid grid-cols-2 gap-2">
              {([
                { value: "partner" as PartnershipType, label: "Imobiliária Parceira" },
                { value: "franchise" as PartnershipType, label: "Franquia" },
              ]).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, type: opt.value }))}
                  className={
                    "px-3 py-2.5 rounded-xl border text-sm font-medium transition-all " +
                    (form.type === opt.value
                      ? "bg-primary-50 border-primary-300 text-primary-700 ring-2 ring-primary-600/20"
                      : "bg-card border-border text-muted-foreground hover:bg-muted")
                  }
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <LabeledInput
              label="ID da empresa parceira *"
              value={form.targetId}
              onChange={(v) => setForm((f) => ({ ...f, targetId: v }))}
              placeholder="Identificador da empresa a vincular"
            />
            <p className="text-[11px] text-muted-foreground mt-1">
              A empresa parceira já deve estar cadastrada na plataforma.
            </p>
          </div>

          <div>
            <label className="block text-sm font-bold text-foreground mb-2">Regra Financeira</label>
            <div className="grid grid-cols-2 gap-3">
              <LabeledInput label="Royalty (%)" type="number" value={form.royaltyPercentage} onChange={(v) => setForm((f) => ({ ...f, royaltyPercentage: v }))} />
              <LabeledInput label="Taxa Adm. (%)" type="number" value={form.adminFee} onChange={(v) => setForm((f) => ({ ...f, adminFee: v }))} />
              <LabeledInput label="Divisão de Comissão" value={form.commissionSplit} onChange={(v) => setForm((f) => ({ ...f, commissionSplit: v }))} placeholder="Ex: 50/50" />
              <LabeledInput label="Taxa por Transação" type="number" value={form.transactionFee} onChange={(v) => setForm((f) => ({ ...f, transactionFee: v }))} />
            </div>
          </div>
        </div>

        <div className="border-t border-border p-4 flex gap-3 bg-muted flex-shrink-0">
          <Button variant="outline" onClick={onClose} className="flex-1">Cancelar</Button>
          <Button onClick={handleSubmit} disabled={saving} className="flex-1">
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            Criar Parceria
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

// ============================================================================
// Gerenciar Acordo
// ============================================================================

interface GerenciarAcordoModalProps {
  partnership: Partnership;
  partnerName: string;
  canEdit: boolean;
  onClose: () => void;
  onUpdated: () => void;
}

export function GerenciarAcordoModal({ partnership, partnerName, canEdit, onClose, onUpdated }: GerenciarAcordoModalProps) {
  const [saving, setSaving] = useState(false);
  const [config, setConfig] = useState<FinancialConfig>(partnership.financial_config ?? EMPTY_CONFIG);
  const auditLogs = partnership.audit_logs ?? [];
  const permissions = partnership.permissions ?? [];

  const handleSave = async () => {
    setSaving(true);
    try {
      await partnershipService.updateFinancialConfig(partnership.id, {
        royalty_percentage: Number(config.royalty_percentage) || 0,
        admin_fee: Number(config.admin_fee) || 0,
        commission_split: config.commission_split,
        transaction_fee: Number(config.transaction_fee) || 0,
      });
      toast.success("Regra financeira atualizada.");
      onUpdated();
      onClose();
    } catch (error: any) {
      toast.error(error?.response?.data?.message ?? "Não foi possível atualizar o acordo.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet open onOpenChange={(next) => { if (!next) onClose(); }}>
      <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-lg flex flex-col">
        <div className="bg-card px-6 py-4 border-b border-border flex items-center gap-3 flex-shrink-0 pr-12">
          <div className="p-2 bg-primary-50 text-primary-700 rounded-lg">
            <Percent className="w-5 h-5" />
          </div>
          <div>
            <SheetTitle className="text-lg font-bold text-foreground">Gerenciar Acordo</SheetTitle>
            <SheetDescription className="text-sm">{partnerName}</SheetDescription>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          <div>
            <h3 className="text-sm font-bold text-foreground mb-3 flex items-center gap-2">
              <Percent className="w-4 h-4 text-primary-600" /> Regra Financeira
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <LabeledInput label="Royalty (%)" type="number" value={String(config.royalty_percentage ?? 0)} onChange={(v) => setConfig((c) => ({ ...c, royalty_percentage: Number(v) || 0 }))} disabled={!canEdit} />
              <LabeledInput label="Taxa Adm. (%)" type="number" value={String(config.admin_fee ?? 0)} onChange={(v) => setConfig((c) => ({ ...c, admin_fee: Number(v) || 0 }))} disabled={!canEdit} />
              <LabeledInput label="Divisão de Comissão" value={config.commission_split ?? ""} onChange={(v) => setConfig((c) => ({ ...c, commission_split: v }))} disabled={!canEdit} />
              <LabeledInput label="Taxa por Transação" type="number" value={String(config.transaction_fee ?? 0)} onChange={(v) => setConfig((c) => ({ ...c, transaction_fee: Number(v) || 0 }))} disabled={!canEdit} />
            </div>
          </div>

          <div>
            <h3 className="text-sm font-bold text-foreground mb-3 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-primary-600" /> Permissões Compartilhadas
            </h3>
            {permissions.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhuma permissão compartilhada.</p>
            ) : (
              <ul className="space-y-2">
                {permissions.map((perm, idx) => (
                  <li key={idx} className="flex items-center justify-between gap-3 p-3 rounded-xl border border-border bg-background/50 text-sm">
                    <span className="font-medium text-foreground">
                      {perm.scope === "shared_portfolio" ? "Portfólio compartilhado" : "Leads"}
                    </span>
                    <span className="text-xs text-muted-foreground uppercase tracking-wider">{perm.access_level}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h3 className="text-sm font-bold text-foreground mb-3 flex items-center gap-2">
              <History className="w-4 h-4 text-primary-600" /> Histórico
            </h3>
            {auditLogs.length === 0 ? (
              <p className="text-sm text-muted-foreground">Sem histórico registrado.</p>
            ) : (
              <ul className="space-y-2">
                {auditLogs.map((log, idx) => (
                  <li key={idx} className="p-3 rounded-xl border border-border bg-background/50">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm font-medium text-foreground">{log.action}</span>
                      <span className="text-xs text-muted-foreground">
                        {log.timestamp ? new Date(log.timestamp).toLocaleString("pt-BR") : "—"}
                      </span>
                    </div>
                    {log.details && <p className="text-xs text-muted-foreground mt-1">{log.details}</p>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="border-t border-border p-4 flex gap-3 bg-muted flex-shrink-0">
          <Button variant="outline" onClick={onClose} className="flex-1">Fechar</Button>
          {canEdit && (
            <Button onClick={handleSave} disabled={saving} className="flex-1">
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              Salvar Alterações
            </Button>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
