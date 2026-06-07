import { useState } from "react";
import {
  AlertCircle,
  Building2,
  Handshake,
  History,
  Loader2,
  MapPin,
  Percent,
  Search,
  Share2,
  ShieldCheck,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "../ui/sheet";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import {
  partnershipService,
  type Partnership,
  type PartnershipType,
  type FinancialConfig,
  type SharingConfig,
  type RoyaltyBase,
  type Permission,
  type PermissionScope,
  type AccessLevel,
  type CompanyLookup,
} from "../services/partnership.service";
import { isValidCnpj, parseCnpj } from "../utils/masks";
import { DocumentInput } from "../ui/document-input";
import { MoneyInput } from "../ui/money-input";
import { PercentInput } from "../ui/percent-input";

const EMPTY_CONFIG: FinancialConfig = {
  royalty_percentage: 0,
  admin_fee: 0,
  transaction_fee: 0,
  commission_split: "",
  royalty_base: "gross_commission",
  commission_model: { owner_company_pct: 50, closing_company_pct: 50 },
};

const EMPTY_SHARING: SharingConfig = {
  share_owner_contact: false,
  allow_co_brokering: false,
  shared_property_types: [],
  shared_regions: [],
};

const ROYALTY_BASE_OPTIONS: { value: RoyaltyBase; label: string }[] = [
  { value: "gross_commission", label: "Comissão bruta" },
  { value: "net_commission", label: "Comissão líquida" },
  { value: "revenue", label: "Receita" },
];

const PROPERTY_TYPE_OPTIONS: { value: string; label: string }[] = [
  { value: "apartment", label: "Apartamento" },
  { value: "house", label: "Casa" },
  { value: "land", label: "Terreno" },
  { value: "commercial", label: "Comercial" },
];

const LABELED_INPUT_CLS =
  "w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all disabled:opacity-60 disabled:cursor-not-allowed";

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
  type?: "text" | "number" | "percent" | "money";
  placeholder?: string;
  disabled?: boolean;
}) {
  // Bridge string state <-> number for the masked inputs, preserving the
  // external (v: string) => void contract so call sites stay unchanged.
  const numValue = value === "" ? undefined : Number(value);
  return (
    <div>
      <label className="block text-xs font-medium text-foreground mb-1">{label}</label>
      {type === "percent" ? (
        <PercentInput
          value={numValue}
          onChange={(v) => onChange(v == null ? "" : String(v))}
          placeholder={placeholder}
          disabled={disabled}
          className={LABELED_INPUT_CLS}
        />
      ) : type === "money" ? (
        <MoneyInput
          withSymbol
          value={numValue}
          onChange={(v) => onChange(v == null ? "" : String(v))}
          placeholder={placeholder}
          disabled={disabled}
          className={LABELED_INPUT_CLS}
        />
      ) : (
        <input
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          disabled={disabled}
          className={LABELED_INPUT_CLS}
        />
      )}
    </div>
  );
}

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
    transactionFee: "",
    ownerCompanyPct: "50",
    closingCompanyPct: "50",
  });

  const ownerPct = Number(form.ownerCompanyPct) || 0;
  const closingPct = Number(form.closingCompanyPct) || 0;
  const commissionSum = ownerPct + closingPct;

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
        setLookupError(
          error?.response?.data?.message ?? "Não foi possível buscar a empresa.",
        );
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
          transaction_fee: Number(form.transactionFee) || 0,
          royalty_base: "gross_commission",
          commission_model: {
            owner_company_pct: ownerPct,
            closing_company_pct: closingPct,
          },
        },
        permissions: [{ scope: "shared_portfolio", access_level: "view" }],
      });
      toast.success(
        "Convite enviado. A parceria é criada quando o administrador da empresa aceitar.",
      );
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
            <SheetDescription className="text-sm">
              Busque a empresa pelo CNPJ e envie um convite de parceria ou franquia.
            </SheetDescription>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          <div>
            <label className="block text-sm font-bold text-foreground mb-1.5">
              CNPJ da empresa *
            </label>
            <div className="flex gap-2">
              <DocumentInput
                mode="cnpj"
                value={cnpj}
                onChange={(v) => {
                  setCnpj(v);
                  resetLookup();
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleSearch();
                }}
                placeholder="00.000.000/0000-00"
                className="flex-1 px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all"
              />
              <Button onClick={handleSearch} disabled={!cnpjValid || searching}>
                {searching ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Search className="w-4 h-4" />
                )}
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
                  <MapPin className="w-3 h-3" />{" "}
                  {[found.city, found.state].filter(Boolean).join("/") ||
                    "Localização não informada"}
                </p>
                {!found.is_active && (
                  <span className="inline-block mt-1 text-[10px] font-bold uppercase tracking-wider text-status-warning">
                    Empresa inativa
                  </span>
                )}
              </div>
            </div>
          )}

          {found && (
            <>
              <div>
                <label className="block text-sm font-bold text-foreground mb-2">
                  Tipo de vínculo *
                </label>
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
                <label className="block text-sm font-bold text-foreground mb-2">
                  Regra Financeira
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <LabeledInput
                    label="Royalty (%)"
                    type="percent"
                    value={form.royaltyPercentage}
                    onChange={(v) => setForm((f) => ({ ...f, royaltyPercentage: v }))}
                  />
                  <LabeledInput
                    label="Taxa Adm. (%)"
                    type="percent"
                    value={form.adminFee}
                    onChange={(v) => setForm((f) => ({ ...f, adminFee: v }))}
                  />
                  <LabeledInput
                    label="Comissão Captadora (%)"
                    type="percent"
                    value={form.ownerCompanyPct}
                    onChange={(v) => setForm((f) => ({ ...f, ownerCompanyPct: v }))}
                  />
                  <LabeledInput
                    label="Comissão Fechamento (%)"
                    type="percent"
                    value={form.closingCompanyPct}
                    onChange={(v) => setForm((f) => ({ ...f, closingCompanyPct: v }))}
                  />
                  <LabeledInput
                    label="Taxa por Transação"
                    type="money"
                    value={form.transactionFee}
                    onChange={(v) => setForm((f) => ({ ...f, transactionFee: v }))}
                  />
                </div>
                {commissionSum !== 100 && (
                  <p className="text-[11px] text-status-warning mt-1.5">
                    A soma das comissões é {commissionSum}%. O ideal é que somem 100%.
                  </p>
                )}
              </div>

              <p className="text-[11px] text-muted-foreground">
                Um convite será enviado ao administrador da empresa. A {typeNoun} é criada quando o
                convite for aceito.
              </p>
            </>
          )}
        </div>

        <div className="border-t border-border p-4 flex gap-3 bg-muted flex-shrink-0">
          <Button variant="outline" onClick={onClose} className="flex-1">
            Cancelar
          </Button>
          <Button onClick={handleSubmit} disabled={!found || saving} className="flex-1">
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            Enviar Convite
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

interface GerenciarAcordoModalProps {
  partnership: Partnership;
  partnerName: string;
  canEdit: boolean;
  onClose: () => void;
  onUpdated: () => void;
}

const PERMISSION_TOGGLES: {
  scope: PermissionScope;
  access_level: AccessLevel;
  label: string;
}[] = [
  { scope: "shared_portfolio", access_level: "view", label: "Portfólio compartilhado — visualizar" },
  { scope: "leads", access_level: "view", label: "Leads — visualizar" },
];

const hasPermission = (perms: Permission[], scope: PermissionScope, level: AccessLevel) =>
  perms.some((p) => p.scope === scope && p.access_level === level);

export function GerenciarAcordoModal({
  partnership,
  partnerName,
  canEdit,
  onClose,
  onUpdated,
}: GerenciarAcordoModalProps) {
  const [saving, setSaving] = useState(false);
  const [config, setConfig] = useState<FinancialConfig>(() => {
    const fc = partnership.financial_config ?? EMPTY_CONFIG;
    return {
      ...EMPTY_CONFIG,
      ...fc,
      commission_model: fc.commission_model ?? EMPTY_CONFIG.commission_model,
    };
  });
  const [sharing, setSharing] = useState<SharingConfig>(() => ({
    ...EMPTY_SHARING,
    ...(partnership.sharing_config ?? {}),
  }));
  const [permissions, setPermissions] = useState<Permission[]>(partnership.permissions ?? []);
  const [regionInput, setRegionInput] = useState("");
  const auditLogs = partnership.audit_logs ?? [];

  const toggleSharedType = (value: string) =>
    setSharing((s) => ({
      ...s,
      shared_property_types: s.shared_property_types.includes(value)
        ? s.shared_property_types.filter((t) => t !== value)
        : [...s.shared_property_types, value],
    }));

  const addRegion = () => {
    const v = regionInput.trim();
    if (v && !sharing.shared_regions.includes(v)) {
      setSharing((s) => ({ ...s, shared_regions: [...s.shared_regions, v] }));
    }
    setRegionInput("");
  };

  const removeRegion = (region: string) =>
    setSharing((s) => ({ ...s, shared_regions: s.shared_regions.filter((r) => r !== region) }));

  const commissionModel = config.commission_model ?? {
    owner_company_pct: 0,
    closing_company_pct: 0,
  };
  const commissionSum =
    (Number(commissionModel.owner_company_pct) || 0) +
    (Number(commissionModel.closing_company_pct) || 0);

  const setCommission = (key: "owner_company_pct" | "closing_company_pct", v: string) =>
    setConfig((c) => ({
      ...c,
      commission_model: {
        owner_company_pct: c.commission_model?.owner_company_pct ?? 0,
        closing_company_pct: c.commission_model?.closing_company_pct ?? 0,
        [key]: Number(v) || 0,
      },
    }));

  const togglePermission = (scope: PermissionScope, level: AccessLevel) =>
    setPermissions((prev) =>
      hasPermission(prev, scope, level)
        ? prev.filter((p) => !(p.scope === scope && p.access_level === level))
        : [...prev, { scope, access_level: level }],
    );

  const handleSave = async () => {
    setSaving(true);
    try {
      await partnershipService.updateFinancialConfig(partnership.id, {
        royalty_percentage: Number(config.royalty_percentage) || 0,
        admin_fee: Number(config.admin_fee) || 0,
        transaction_fee: Number(config.transaction_fee) || 0,
        royalty_base: config.royalty_base ?? "gross_commission",
        commission_model: {
          owner_company_pct: Number(commissionModel.owner_company_pct) || 0,
          closing_company_pct: Number(commissionModel.closing_company_pct) || 0,
        },
        ...(config.commission_split ? { commission_split: config.commission_split } : {}),
      });
      await partnershipService.updateSharingConfig(partnership.id, sharing);
      await partnershipService.updatePermissions(partnership.id, permissions);
      toast.success("Acordo atualizado.");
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
              <Percent className="w-4 h-4 text-primary-600" /> Modelo de Comissão
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <LabeledInput
                label="Captadora (%)"
                type="percent"
                value={String(commissionModel.owner_company_pct ?? 0)}
                onChange={(v) => setCommission("owner_company_pct", v)}
                disabled={!canEdit}
              />
              <LabeledInput
                label="Fechamento (%)"
                type="percent"
                value={String(commissionModel.closing_company_pct ?? 0)}
                onChange={(v) => setCommission("closing_company_pct", v)}
                disabled={!canEdit}
              />
            </div>
            <p
              className={
                "text-[11px] mt-1.5 " +
                (commissionSum === 100 ? "text-muted-foreground" : "text-status-warning")
              }
            >
              {commissionSum === 100
                ? "Captadora + Fechamento somam 100%."
                : `A soma é ${commissionSum}%. O ideal é que somem 100%.`}
            </p>
          </div>

          <div>
            <h3 className="text-sm font-bold text-foreground mb-3 flex items-center gap-2">
              <Percent className="w-4 h-4 text-primary-600" /> Royalty e Taxas
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <LabeledInput
                label="Royalty (%)"
                type="percent"
                value={String(config.royalty_percentage ?? 0)}
                onChange={(v) => setConfig((c) => ({ ...c, royalty_percentage: Number(v) || 0 }))}
                disabled={!canEdit}
              />
              <div>
                <label className="block text-xs font-medium text-foreground mb-1">
                  Base do Royalty
                </label>
                <select
                  value={config.royalty_base ?? "gross_commission"}
                  onChange={(e) =>
                    setConfig((c) => ({ ...c, royalty_base: e.target.value as RoyaltyBase }))
                  }
                  disabled={!canEdit}
                  className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {ROYALTY_BASE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <LabeledInput
                label="Taxa Adm. (%)"
                type="percent"
                value={String(config.admin_fee ?? 0)}
                onChange={(v) => setConfig((c) => ({ ...c, admin_fee: Number(v) || 0 }))}
                disabled={!canEdit}
              />
              <LabeledInput
                label="Taxa por Transação"
                type="money"
                value={String(config.transaction_fee ?? 0)}
                onChange={(v) =>
                  setConfig((c) => ({ ...c, transaction_fee: Number(v) || 0 }))
                }
                disabled={!canEdit}
              />
            </div>
          </div>

          <div>
            <h3 className="text-sm font-bold text-foreground mb-3 flex items-center gap-2">
              <Share2 className="w-4 h-4 text-primary-600" /> Compartilhamento
            </h3>
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-4 p-3 rounded-xl border border-border bg-background/50">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">
                    Compartilhar contato do proprietário
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Expõe os dados de contato do proprietário ao parceiro.
                  </p>
                </div>
                <Switch
                  checked={sharing.share_owner_contact}
                  disabled={!canEdit}
                  onCheckedChange={(v) => setSharing((s) => ({ ...s, share_owner_contact: v }))}
                />
              </div>
              <div className="flex items-start justify-between gap-4 p-3 rounded-xl border border-border bg-background/50">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">Permitir co-corretagem</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Habilita o parceiro a atuar em conjunto nos imóveis compartilhados.
                  </p>
                </div>
                <Switch
                  checked={sharing.allow_co_brokering}
                  disabled={!canEdit}
                  onCheckedChange={(v) => setSharing((s) => ({ ...s, allow_co_brokering: v }))}
                />
              </div>
            </div>

            <div className="mt-3">
              <p className="text-xs font-medium text-foreground mb-1">
                Tipos de imóvel compartilhados
              </p>
              <p className="text-[11px] text-muted-foreground mb-2">
                Nenhum selecionado = todos os tipos são compartilhados.
              </p>
              <div className="flex flex-wrap gap-1.5">
                {PROPERTY_TYPE_OPTIONS.map((opt) => {
                  const active = sharing.shared_property_types.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={!canEdit}
                      onClick={() => toggleSharedType(opt.value)}
                      className={
                        "px-2.5 py-1 rounded-lg text-xs font-medium border transition-all disabled:opacity-60 disabled:cursor-not-allowed " +
                        (active
                          ? "bg-primary-50 border-primary-300 text-primary-700"
                          : "bg-card border-border text-muted-foreground hover:bg-muted")
                      }
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-3">
              <p className="text-xs font-medium text-foreground mb-1">Regiões compartilhadas</p>
              <p className="text-[11px] text-muted-foreground mb-2">
                Cidade ou bairro. Vazio = todas as regiões.
              </p>
              {sharing.shared_regions.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {sharing.shared_regions.map((region) => (
                    <span
                      key={region}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs bg-muted text-foreground"
                    >
                      {region}
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => removeRegion(region)}
                          aria-label={`Remover ${region}`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              )}
              {canEdit && (
                <input
                  type="text"
                  value={regionInput}
                  onChange={(e) => setRegionInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addRegion();
                    }
                  }}
                  placeholder="Digite uma região e pressione Enter"
                  className="w-full px-3 py-2 bg-card border border-border rounded-xl text-sm focus:ring-2 focus:ring-primary-600/20 focus:border-primary-600 outline-none transition-all"
                />
              )}
            </div>
          </div>

          <div>
            <h3 className="text-sm font-bold text-foreground mb-3 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-primary-600" /> Permissões Compartilhadas
            </h3>
            <div className="space-y-2">
              {PERMISSION_TOGGLES.map((perm) => (
                <label
                  key={`${perm.scope}-${perm.access_level}`}
                  className="flex items-center justify-between gap-3 p-3 rounded-xl border border-border bg-background/50 cursor-pointer"
                >
                  <span className="text-sm font-medium text-foreground">{perm.label}</span>
                  <Switch
                    checked={hasPermission(permissions, perm.scope, perm.access_level)}
                    disabled={!canEdit}
                    onCheckedChange={() => togglePermission(perm.scope, perm.access_level)}
                  />
                </label>
              ))}
            </div>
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
                    {log.details && (
                      <p className="text-xs text-muted-foreground mt-1">{log.details}</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="border-t border-border p-4 flex gap-3 bg-muted flex-shrink-0">
          <Button variant="outline" onClick={onClose} className="flex-1">
            Fechar
          </Button>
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
