import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { ExpandableSidePanel } from "./ExpandableSidePanel";
import { Button } from "../ui/button";
import { Input, inputClassNames } from "../ui/input";
import { DatePicker } from "../ui/date-picker";
import { Label } from "../ui/label";
import { NativeSelect } from "../ui/native-select";
import { PhoneInput } from "../ui/phone-input";
import { DocumentInput } from "../ui/document-input";

const MARITAL_STATUS_OPTIONS = [
  { value: "", label: "Não informado" },
  { value: "single", label: "Solteiro(a)" },
  { value: "married", label: "Casado(a)" },
  { value: "stable_union", label: "União estável" },
  { value: "divorced", label: "Divorciado(a)" },
  { value: "widowed", label: "Viúvo(a)" },
  { value: "separated", label: "Separado(a)" },
] as const;

const MARITAL_REGIME_OPTIONS = [
  { value: "", label: "Não informado" },
  { value: "Comunhão parcial de bens", label: "Comunhão parcial de bens" },
  { value: "Comunhão universal de bens", label: "Comunhão universal de bens" },
  { value: "Separação convencional de bens", label: "Separação convencional de bens" },
  { value: "Separação obrigatória de bens", label: "Separação obrigatória de bens" },
  { value: "Participação final nos aquestos", label: "Participação final nos aquestos" },
] as const;

const DEDICATED_CUSTOM_KEYS = new Set(["marital_status", "marital_regime"]);
import type { PartyDTO, UpdatePartyDTO } from "../services/deal.service";
import { parsePhoneBR, parseCpfCnpj, isValidCpfCnpj, toDateInputValue } from "../utils/masks";
import { FieldProvenanceBadge } from "../ui/FieldWithProvenance";

export function EditPartyDialog({
  open,
  onOpenChange,
  party,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  party: PartyDTO | null;
  onSave: (patch: UpdatePartyDTO) => Promise<void> | void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [docValue, setDocValue] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [customFields, setCustomFields] = useState<Record<string, string>>({});
  const [removedCustomFields, setRemovedCustomFields] = useState<string[]>([]);
  const [newCustomKey, setNewCustomKey] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !party) return;
    setName(party.name ?? "");
    setEmail(party.email ?? "");
    setPhone(parsePhoneBR(party.phone ?? ""));
    setDocValue(parseCpfCnpj(party.document ?? ""));
    setBirthDate(toDateInputValue(party.birth_date ?? ""));
    setCustomFields({ ...(party.custom_fields ?? {}) });
    setRemovedCustomFields([]);
    setNewCustomKey("");
    setSaving(false);
  }, [open, party]);

  const nameChanged = (party?.name ?? "") !== name;
  const emailChanged = (party?.email ?? "") !== email;
  const phoneChanged = parsePhoneBR(party?.phone ?? "") !== phone;
  const docChanged = parseCpfCnpj(party?.document ?? "") !== docValue;
  const birthChanged = toDateInputValue(party?.birth_date ?? "") !== birthDate;

  const origin = (
    changed: boolean,
    provenance: NonNullable<PartyDTO["field_provenance"]>[string] | undefined,
  ) =>
    changed ? (
      <span className="text-micro font-bold uppercase tracking-wide text-status-warning">
        Editado agora
      </span>
    ) : (
      <FieldProvenanceBadge provenance={provenance} />
    );

  const customFieldLabel = (key: string) =>
    key
      .replace(/_/g, " ")
      .replace(/(^|\s)(\S)/g, (_, prefix: string, first: string) =>
        prefix + first.toLocaleUpperCase("pt-BR"),
      );

  const removeCustomField = (key: string) => {
    setCustomFields((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    if (party?.custom_fields && key in party.custom_fields) {
      setRemovedCustomFields((prev) => (prev.includes(key) ? prev : [...prev, key]));
    }
  };

  const maritalStatus = customFields.marital_status ?? "";
  const maritalRegime = customFields.marital_regime ?? "";
  const requiresRegime = maritalStatus === "married" || maritalStatus === "stable_union";
  const maritalStatusChanged = (party?.custom_fields?.marital_status ?? "") !== maritalStatus;
  const maritalRegimeChanged = (party?.custom_fields?.marital_regime ?? "") !== maritalRegime;

  const setDedicatedCustomField = (key: "marital_status" | "marital_regime", value: string) => {
    setCustomFields((prev) => {
      const next = { ...prev };
      if (!value) {
        delete next[key];
      } else {
        next[key] = value;
      }
      if (key === "marital_status" && value !== "married" && value !== "stable_union") {
        delete next.marital_regime;
      }
      return next;
    });
    setRemovedCustomFields((prev) => {
      let next = prev.filter((removed) => removed !== key);
      if (!value && party?.custom_fields && key in party.custom_fields) {
        next = [...next, key];
      }
      if (
        key === "marital_status" &&
        value !== "married" &&
        value !== "stable_union" &&
        party?.custom_fields &&
        "marital_regime" in party.custom_fields &&
        !next.includes("marital_regime")
      ) {
        next = [...next, "marital_regime"];
      }
      return next;
    });
  };

  const extraCustomEntries = Object.entries(customFields).filter(
    ([key]) => !DEDICATED_CUSTOM_KEYS.has(key),
  );

  const documentValid = !docValue || isValidCpfCnpj(docValue);
  const isCompany =
    party?.kind === "company" || docValue.replace(/\D/g, "").length === 14;
  const canSubmit = name.trim() !== "" && email.trim() !== "" && documentValid && !saving;

  return (
    <ExpandableSidePanel
      open={open}
      onClose={() => onOpenChange(false)}
      defaultSize="lg"
      expandedSize="2xl"
      zIndex={60}
      renderHeader={({ expandButton, closeButton }) => (
        <div className="flex-none px-6 py-5 border-b border-border bg-card">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-foreground">Editar dados da parte</h2>
              <p className="text-sm text-muted-foreground mt-0.5">
                Complete ou corrija os dados de cadastro. O documento (CPF/CNPJ) é exigido para enviar o contrato à assinatura.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {expandButton}
              {closeButton}
            </div>
          </div>
        </div>
      )}
    >
      <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <Label htmlFor="party-edit-name">Nome</Label>
            {origin(nameChanged, party?.field_provenance?.name)}
          </div>
          <Input id="party-edit-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex: Maria Silva" />
          {!name.trim() && <p className="text-xs text-status-critical mt-1">Nome é obrigatório.</p>}
        </div>
        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <Label htmlFor="party-edit-email">Email</Label>
            {origin(emailChanged, party?.field_provenance?.email)}
          </div>
          <Input id="party-edit-email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="maria@exemplo.com" />
          {!email.trim() && <p className="text-xs text-status-critical mt-1">E-mail é obrigatório.</p>}
        </div>
        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <Label htmlFor="party-edit-phone">Telefone</Label>
            {origin(phoneChanged, party?.field_provenance?.phone)}
          </div>
          <PhoneInput id="party-edit-phone" value={phone} onChange={setPhone} placeholder="(00) 00000-0000" className={inputClassNames} />
        </div>
        {!isCompany && (
          <div className="space-y-1">
            <div className="flex items-center gap-1.5">
              <Label htmlFor="party-edit-birth">Data de nascimento</Label>
              {origin(birthChanged, party?.field_provenance?.birth_date)}
            </div>
            <DatePicker
              id="party-edit-birth"
              value={birthDate}
              onChange={setBirthDate}
              startYear={1900}
              clearable
            />
            <p className="text-xs text-muted-foreground">
              Opcional. Usada na qualificação das partes e no contrato.
            </p>
          </div>
        )}
        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <Label htmlFor="party-edit-doc">Documento (CPF/CNPJ)</Label>
            {origin(docChanged, party?.field_provenance?.document)}
          </div>
          <DocumentInput
            id="party-edit-doc"
            value={docValue}
            onChange={setDocValue}
            placeholder="000.000.000-00"
            className={inputClassNames}
          />
          {docValue && !documentValid && <p className="text-xs text-status-critical mt-1">CPF/CNPJ inválido.</p>}
        </div>
        {!isCompany && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                <Label htmlFor="party-edit-marital-status">Estado civil</Label>
                {origin(maritalStatusChanged, party?.field_provenance?.marital_status)}
              </div>
              <NativeSelect
                id="party-edit-marital-status"
                aria-label="Estado civil"
                value={maritalStatus}
                onChange={(e) => setDedicatedCustomField("marital_status", e.target.value)}
                className={inputClassNames}
              >
                {MARITAL_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value || "empty"} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </NativeSelect>
            </div>
            {requiresRegime && (
              <div className="space-y-1">
                <div className="flex items-center gap-1.5">
                  <Label htmlFor="party-edit-marital-regime">Regime de bens</Label>
                  {origin(maritalRegimeChanged, party?.field_provenance?.marital_regime)}
                </div>
                <NativeSelect
                  id="party-edit-marital-regime"
                  aria-label="Regime de bens"
                  value={maritalRegime}
                  onChange={(e) => setDedicatedCustomField("marital_regime", e.target.value)}
                  className={inputClassNames}
                >
                  {MARITAL_REGIME_OPTIONS.map((opt) => (
                    <option key={opt.value || "empty"} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            )}
            {party?.role === "guarantor" && (
              <p className="sm:col-span-2 text-xs text-muted-foreground">
                Súmula 332 STJ: fiador(a) casado(a) ou em união estável exige outorga conjugal — apenas separação convencional dispensa.
              </p>
            )}
          </div>
        )}
        <div className="space-y-2 rounded-xl border border-border bg-muted/20 p-3">
          <div className="flex items-center gap-1.5">
            <Label>Outros dados da parte</Label>
            <span className="text-micro font-semibold uppercase tracking-wide text-muted-foreground">
              editável · com origem
            </span>
          </div>
          {extraCustomEntries.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Nenhum campo adicional. Adicione um campo abaixo (ex.: profissão, endereço).
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {extraCustomEntries.map(([key, value]) => {
                const changed = (party?.custom_fields?.[key] ?? "") !== value;
                const fieldId = `party-custom-field-${key}`;
                return (
                  <div key={key} className="min-w-0 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <Label htmlFor={fieldId} className="truncate">{customFieldLabel(key)}</Label>
                        {origin(changed, party?.field_provenance?.[key])}
                      </div>
                      <button
                        type="button"
                        onClick={() => removeCustomField(key)}
                        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-status-critical"
                        aria-label={`Remover ${customFieldLabel(key)}`}
                        title={`Remover ${customFieldLabel(key)}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <Input
                      id={fieldId}
                      value={value}
                      onChange={(e) =>
                        setCustomFields((prev) => ({ ...prev, [key]: e.target.value }))
                      }
                      placeholder="Não informado"
                    />
                  </div>
                );
              })}
            </div>
          )}
          <div className="flex items-center gap-2 pt-1">
            <Input
              aria-label="Nome do novo campo personalizado"
              value={newCustomKey}
              onChange={(e) => setNewCustomKey(e.target.value)}
              placeholder="Novo campo (ex.: profissão)"
              className="h-8"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 shrink-0"
              disabled={!newCustomKey.trim()}
              onClick={() => {
                const key = newCustomKey.trim();
                if (!key) return;
                setCustomFields((prev) => (key in prev ? prev : { ...prev, [key]: "" }));
                setRemovedCustomFields((prev) => prev.filter((removed) => removed !== key));
                setNewCustomKey("");
              }}
            >
              Adicionar
            </Button>
          </div>
        </div>
      </div>

      <div className="flex-none px-6 py-4 border-t border-border bg-card">
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button
            disabled={!canSubmit}
            onClick={async () => {
              if (!party) return;
              setSaving(true);
              try {
                const changedCustomFields: Record<string, string> = {};
                for (const [key, value] of Object.entries(customFields)) {
                  const trimmed = value.trim();
                  if ((party.custom_fields?.[key] ?? "") !== trimmed) {
                    changedCustomFields[key] = trimmed;
                  }
                }
                await onSave({
                  ...(nameChanged ? { name: name.trim() } : {}),
                  ...(emailChanged ? { email: email.trim() } : {}),
                  ...(phoneChanged ? { phone: phone.trim() } : {}),
                  ...(docChanged ? { document: docValue } : {}),
                  ...(birthChanged ? { birth_date: birthDate } : {}),
                  ...(Object.keys(changedCustomFields).length > 0 ? { custom_fields: changedCustomFields } : {}),
                  ...(removedCustomFields.length > 0 ? { removed_custom_fields: removedCustomFields } : {}),
                });
                onOpenChange(false);
              } finally {
                setSaving(false);
              }
            }}
          >
            {saving ? "Salvando..." : "Salvar"}
          </Button>
        </div>
      </div>
    </ExpandableSidePanel>
  );
}

