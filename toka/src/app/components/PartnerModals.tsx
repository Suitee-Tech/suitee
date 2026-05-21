import { useState } from "react";
import { AlertCircle, Building2, Handshake, History, Loader2, MapPin, Percent, Search, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "./ui/sheet";
import { Button } from "./ui/button";
import {
  partnershipService,
  type Partnership,
  type PartnershipType,
  type FinancialConfig,
  type CompanyLookup,
} from "../services/partnership.service";
import { formatCnpj, isValidCnpj, parseCnpj } from "../utils/masks";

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
  const [cnpj, setCnpj] = useState("");
  const [searching, setSearching] = useState(false);
  const [found, setFound] = useState<CompanyLookup | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    type: "partner" as PartnershipType,
    royaltyPercentage: "",
    adminFee: "",
    commissionSplit: "",
    transactionFee: "",
  });

  const cnpjValid = isValidCnpj(cnpj);

  const resetLookup = () => {
    setFound(null);
    setLookupError(null);
  };

  const handleSearch = async () => {
    if (!cnpjValid || searching) return;
    setSearching(true);
    resetLookup();
    try {
      const company = await partnershipService.lookupByCnpj(parseCnpj(cnpj));
      setFound(company);
    } catch (error: any) {
      if (error?.response?.status === 404) {
        setLookupError("Nenhuma empresa encontrada para este CNPJ.");
      } else {
        setLookupError(error?.response?.data?.message ?? "Não foi possível buscar a empresa.");
      }
    } finally {
      setSearching(false);
    }
  };

  const handleSubmit = async () => {
    if (!found) return;
    setSaving(true);
    try {
      await partnershipService.create({
        target_id: found.id,
        type: form.type,
        financial_config: {
          royalty_percentage: Number(form.royaltyPercentage) || 0,
          admin_fee: Number(form.adminFee) || 0,
          commission_split: form.commissionSplit.trim(),
          transaction_fee: Number(form.transactionFee) || 0,
        },
        permissions: [{ scope: "shared_portfolio", access_level: "view" }],
      });
      toast.success("Convite enviado. A parceria é criada quando o administrador da empresa aceitar.");
      onCreated();
      onClose();
    } catch (error: any) {
      toast.error(error?.response?.data?.message ?? "Não foi possível enviar o convite.");
    } finally {
      setSaving(false);
    }
  };

  const typeNoun = form.type === "franchise" ? "franquia" : "parceria";

  return (
    <Sheet open onOpenChange={(next) => { if (!next) onClose(); }}>
      <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-lg flex flex-col">
        <div className="bg-card px-6 py-4 border-b border-border flex items-center gap-3 flex-shrink-0 pr-12">
          <div className="p-2 bg-primary-50 text-primary-700 rounded-lg">
            <Handshake className="w-5 h-5" />
          </div>
          <div>
            <SheetTitle className="text-lg font-bold text-foreground">Convidar Parceiro</SheetTitle>
            <SheetDescription className="text-sm">Busque a empresa pelo CNPJ e envie um convite de parceria ou franquia.</SheetDescription>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* CNPJ search */}
          <div>
            <label className="block text-sm font-bold text-foreground mb-1.5">CNPJ da empresa *</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={formatCnpj(cnpj)}
                onChange={(e) => { setCnpj(e.target.value); resetLookup(); }}
                onKeyDown={(e) => { if (e.key === "Enter") handleSearch(); }}
                placeholder="00.000.000/0000-00"
                maxLength={18}
                inputMode="numeric"
                className="flex-1 px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all"
              />
              <Button onClick={handleSearch} disabled={!cnpjValid || searching}>
                {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                Buscar
              </Button>
            </div>
            {cnpj.length > 0 && !cnpjValid && (
              <p className="text-[11px] text-status-critical mt-1">CNPJ inválido.</p>
            )}
            {lookupError && (
              <p className="text-xs text-status-critical mt-2 flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" /> {lookupError}
              </p>
            )}
          </div>

          {/* Found company */}
          {found && (
            <div className="bg-primary-50 border border-primary-200 rounded-xl p-4 flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-card text-primary-600 flex items-center justify-center shrink-0 border border-primary-100">
                <Building2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-foreground truncate">{found.name}</p>
                {found.legal_name && found.legal_name !== found.name && (
                  <p className="text-xs text-muted-foreground truncate">{found.legal_name}</p>
                )}
                <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1">
                  <MapPin className="w-3 h-3" /> {[found.city, found.state].filter(Boolean).join("/") || "Localização não informada"}
                </p>
                {!found.is_active && (
                  <span className="inline-block mt-1 text-[10px] font-bold uppercase tracking-wider text-status-warning">Empresa inativa</span>
                )}
              </div>
            </div>
          )}

          {/* Invite details — shown only after a company is found */}
          {found && (
            <>
              <div>
                <label className="block text-sm font-bold text-foreground mb-2">Tipo de vínculo *</label>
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
                <label className="block text-sm font-bold text-foreground mb-2">Regra Financeira</label>
                <div className="grid grid-cols-2 gap-3">
                  <LabeledInput label="Royalty (%)" type="number" value={form.royaltyPercentage} onChange={(v) => setForm((f) => ({ ...f, royaltyPercentage: v }))} />
                  <LabeledInput label="Taxa Adm. (%)" type="number" value={form.adminFee} onChange={(v) => setForm((f) => ({ ...f, adminFee: v }))} />
                  <LabeledInput label="Divisão de Comissão" value={form.commissionSplit} onChange={(v) => setForm((f) => ({ ...f, commissionSplit: v }))} placeholder="Ex: 50/50" />
                  <LabeledInput label="Taxa por Transação" type="number" value={form.transactionFee} onChange={(v) => setForm((f) => ({ ...f, transactionFee: v }))} />
                </div>
              </div>

              <p className="text-[11px] text-muted-foreground">
                Um convite será enviado ao administrador da empresa. A {typeNoun} é criada quando o convite for aceito.
              </p>
            </>
          )}
        </div>

        <div className="border-t border-border p-4 flex gap-3 bg-muted flex-shrink-0">
          <Button variant="outline" onClick={onClose} className="flex-1">Cancelar</Button>
          <Button onClick={handleSubmit} disabled={!found || saving} className="flex-1">
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            Enviar Convite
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
