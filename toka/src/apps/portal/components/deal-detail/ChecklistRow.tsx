import { useState, useCallback, useMemo, useEffect } from "react";
import { clsx } from "clsx";
import { CheckCircle2, Clock, FileText, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../../../../shared/ui/button";
import { DocumentViewerDialog } from "../../../../shared/components/DocumentViewerDialog";
import { FileDropzone } from "../FileDropzone";
import { DocumentInput } from "../../../../shared/ui/document-input";
import { ChecklistItemDTO, DealDTO } from "../../../../shared/services/deal.service";
import { PortalPartyFieldsUpdateRequest } from "../../services/portal.service";
import { parseCpfCnpj, isValidCpfCnpj } from "../../../../shared/utils/masks";
import { fetchPortalContent, toPortalOwnedFileUrl } from "../../services/portal-content";
import { withGatewayToken, toGatewayUrl } from "../../../../shared/services/api";
import { getPortalAccessToken } from "../../services/portal-api";
import { CHECKLIST_CATEGORY_LABELS } from "../../../../shared/data";
import { portalService } from "../../services/portal.service";

export function RequiredMark({ on }: { on?: boolean }) {
  return on ? <span className="text-status-critical"> *</span> : null;
}

export function ChecklistRow({
  item,
  onUpload,
  onUpdatePartyFields,
  dealParties,
}: {
  item: ChecklistItemDTO;
  onUpload: (id: string, file: File) => void;
  onUpdatePartyFields: (id: string, req: PortalPartyFieldsUpdateRequest) => Promise<void>;
  dealParties?: DealDTO["parties"];
}) {
  const [viewerOpen, setViewerOpen] = useState(false);
  const [isSavingFields, setIsSavingFields] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const viewerUrl = useMemo(() => {
    if (!item.file_url) return "";
    // O arquivo do checklist é gravado com a rota de OPERADOR
    // (`/api/v1/deals/:id/checklist/:itemId/download`, gate `deals:read`), que o
    // cliente não atravessa. A rota do portal autoriza pela identidade dele.
    const portalUrl = toPortalOwnedFileUrl(item.file_url);
    return withGatewayToken(toGatewayUrl(portalUrl), getPortalAccessToken());
  }, [item.file_url]);

  const partyId = item.party_id;
  const myParty = useMemo(() => (dealParties || []).find((p) => p.id === partyId), [dealParties, partyId]);
  // Memoizado: `item.requested_fields ?? []` cria um array NOVO a cada render
  // e, como `customFields` e o effect de seed dependem dele, o formulário
  // re-seedava os campos a cada tecla — apagando o que o cliente digitava.
  const requestedFields = useMemo(() => item.requested_fields ?? [], [item.requested_fields]);
  const baseField = useCallback((key: string) => requestedFields.find((f) => (f.key ?? "").trim() === key), [requestedFields]);
  const fullNameField = baseField("full_name");
  const cpfField = baseField("cpf");
  const birthField = baseField("birth_date");
  const phoneField = baseField("phone");
  const isFormOnly = item.request_mode === "form";
  const customFields = useMemo(
    () =>
      requestedFields.filter((f) => {
        const k = (f.key ?? "").trim();
        return k !== "full_name" && k !== "cpf" && k !== "birth_date" && k !== "phone";
      }),
    [requestedFields],
  );

  const [fullName, setFullName] = useState("");
  const [cpf, setCpf] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [phone, setPhone] = useState("");
  const [customValues, setCustomValues] = useState<Record<string, string>>({});

  useEffect(() => {
    setFullName(myParty?.name ?? "");
    setCpf(parseCpfCnpj(myParty?.document ?? ""));
    setBirthDate(myParty?.birth_date ?? "");
    setPhone(myParty?.phone ?? "");
    const seed: Record<string, string> = {};
    for (const f of customFields) {
      const key = (f.key ?? "").trim();
      if (!key) continue;
      seed[key] = myParty?.custom_fields?.[key] ?? "";
    }
    setCustomValues(seed);
    setFieldErrors({});
  }, [myParty?.name, myParty?.document, myParty?.birth_date, myParty?.phone, myParty?.custom_fields, customFields]);

  const requiresField = (f?: { required?: boolean }) => !!f?.required;
  const isFilled = (v: string) => v.trim() !== "";

  // Labels dos campos obrigatórios ainda NÃO salvos na parte. Baseia-se na
  // parte PERSISTIDA (myParty), não no formulário — preserva a semântica
  // "salvar antes de enviar" e evita 422 no backend.
  const missingRequiredPersistedLabels = useCallback((): string[] => {
    const labels: string[] = [];
    if (fullNameField && requiresField(fullNameField) && !isFilled(myParty?.name ?? "")) labels.push("Nome completo");
    if (cpfField && requiresField(cpfField) && !isFilled(myParty?.document ?? "")) labels.push(cpfField.label || "CPF");
    if (birthField && requiresField(birthField) && !isFilled(myParty?.birth_date ?? "")) labels.push("Data de nascimento");
    if (phoneField && requiresField(phoneField) && !isFilled(myParty?.phone ?? "")) labels.push(phoneField.label || "Telefone/WhatsApp");
    for (const f of customFields) {
      const key = (f.key ?? "").trim();
      if (!key) continue;
      if (requiresField(f) && !isFilled(myParty?.custom_fields?.[key] ?? "")) labels.push(f.label || key);
    }
    return labels;
  }, [fullNameField, cpfField, birthField, phoneField, customFields, myParty]);

  // Valida o formulário e devolve erros por campo (chave do campo → mensagem).
  const validateForm = useCallback((): Record<string, string> => {
    const errs: Record<string, string> = {};
    if (fullNameField && requiresField(fullNameField) && !isFilled(fullName)) errs.full_name = "Campo obrigatório";
    if (cpfField) {
      if (requiresField(cpfField) && !isFilled(cpf)) errs.cpf = "Campo obrigatório";
      else if (isFilled(cpf) && !isValidCpfCnpj(cpf)) errs.cpf = "CPF/CNPJ inválido";
    }
    if (birthField && requiresField(birthField) && !isFilled(birthDate)) errs.birth_date = "Campo obrigatório";
    if (phoneField && requiresField(phoneField) && !isFilled(phone)) errs.phone = "Campo obrigatório";
    for (const f of customFields) {
      const key = (f.key ?? "").trim();
      if (!key) continue;
      if (requiresField(f) && !isFilled(customValues[key] ?? "")) errs[key] = "Campo obrigatório";
    }
    return errs;
  }, [fullNameField, cpfField, birthField, phoneField, customFields, fullName, cpf, birthDate, phone, customValues]);

  const cpfInvalid = !!cpfField && isFilled(cpf) && !isValidCpfCnpj(cpf);
  const missingLabels = missingRequiredPersistedLabels();
  const canUpload = requestedFields.length === 0 || missingLabels.length === 0;
  const showFields = requestedFields.length > 0 && item.party_id;
  const hasRequired = requestedFields.some((f) => requiresField(f));

  const inputClass = useCallback(
    (hasError?: boolean) =>
      clsx(
        "w-full px-3 py-2 bg-card border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary",
        hasError ? "border-status-critical" : "border-border",
      ),
    [],
  );

  const handleSaveFields = useCallback(async () => {
    if (!item.party_id) return;
    const errs = validateForm();
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;
    setIsSavingFields(true);
    try {
      await onUpdatePartyFields(item.id, {
        name: fullName.trim() || undefined,
        document: parseCpfCnpj(cpf) || undefined,
        birth_date: birthDate.trim() || undefined,
        phone: phone.trim() || undefined,
        custom_fields: customValues,
      });
      toast.success(isFormOnly ? "Dados enviados — não é necessário anexar arquivo." : "Dados atualizados.");
    } catch {
      toast.error("Não foi possível salvar os dados.");
    } finally {
      setIsSavingFields(false);
    }
  }, [item.party_id, item.id, validateForm, onUpdatePartyFields, fullName, cpf, birthDate, phone, customValues, isFormOnly]);

  return (
    <div className="bg-card border border-border rounded-2xl p-4 flex flex-col gap-3">
      <div className="flex items-start gap-3 min-w-0">
        <div className="mt-0.5">
          {item.status === "APPROVED" && <CheckCircle2 className="w-5 h-5 text-status-ok flex-shrink-0" />}
          {item.status === "UPLOADED" && <Clock className="w-5 h-5 text-status-warning flex-shrink-0" />}
          {item.status === "PENDING" && <FileText className="w-5 h-5 text-muted-foreground/70 flex-shrink-0" />}
          {item.status === "REJECTED" && <XCircle className="w-5 h-5 text-status-critical flex-shrink-0" />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-foreground leading-snug">{item.name}</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {CHECKLIST_CATEGORY_LABELS[item.category as keyof typeof CHECKLIST_CATEGORY_LABELS] || item.category}
          </p>
          {item.status === "REJECTED" && item.rejection_reason && (
            <p className="text-xs text-status-critical mt-1 font-medium">Recusado: {item.rejection_reason}</p>
          )}
          {(item.status === "APPROVED" || item.status === "UPLOADED") && item.file_url && (
            <>
              <Button
                type="button"
                variant="link"
                size="sm"
                onClick={() => setViewerOpen(true)}
                className="mt-2 h-auto p-0 text-xs font-bold text-status-ok hover:text-status-ok"
              >
                Visualizar documento enviado
              </Button>
              {viewerUrl && (
                <DocumentViewerDialog
                  open={viewerOpen}
                  onOpenChange={setViewerOpen}
                  url={viewerUrl}
                  title={item.name}
                  contentType={item.content_type || null}
                  fetchContent={fetchPortalContent}
                />
              )}
            </>
          )}
        </div>
      </div>

      {showFields && (
        <div className="space-y-3 rounded-xl border border-border bg-muted/40 p-3">
          <div>
            <p className="text-xs font-bold text-foreground/80">
              {isFormOnly ? "Preencha os dados para enviar (sem anexo)" : "Preencha os dados antes de enviar"}
            </p>
            {hasRequired && (
              <p className="text-caption text-muted-foreground mt-0.5">
                Campos com <span className="text-status-critical">*</span> são obrigatórios.
              </p>
            )}
          </div>
          {fullNameField && (
            <div className="space-y-1">
              <label className="text-xs font-bold text-foreground">
                Nome completo<RequiredMark on={requiresField(fullNameField)} />
              </label>
              <input
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className={inputClass(!!fieldErrors.full_name)}
                placeholder="Digite o nome completo"
              />
              {fieldErrors.full_name && (
                <p className="text-xs text-status-critical font-medium">{fieldErrors.full_name}</p>
              )}
            </div>
          )}
          {cpfField && (
            <div className="space-y-1">
              <label className="text-xs font-bold text-foreground">
                {cpfField.label || "CPF"}<RequiredMark on={requiresField(cpfField)} />
              </label>
              <DocumentInput
                value={cpf}
                onChange={setCpf}
                className={inputClass(!!fieldErrors.cpf || cpfInvalid)}
                placeholder="Digite o CPF ou CNPJ"
              />
              {(fieldErrors.cpf || cpfInvalid) && (
                <p className="text-xs text-status-critical font-medium">{fieldErrors.cpf || "CPF/CNPJ inválido"}</p>
              )}
            </div>
          )}
          {birthField && (
            <div className="space-y-1">
              <label className="text-xs font-bold text-foreground">
                Data de nascimento<RequiredMark on={requiresField(birthField)} />
              </label>
              <input
                type="date"
                value={birthDate}
                onChange={(e) => setBirthDate(e.target.value)}
                className={inputClass(!!fieldErrors.birth_date)}
              />
              {fieldErrors.birth_date && (
                <p className="text-xs text-status-critical font-medium">{fieldErrors.birth_date}</p>
              )}
            </div>
          )}
          {phoneField && (
            <div className="space-y-1">
              <label className="text-xs font-bold text-foreground">
                {phoneField.label || "Telefone/WhatsApp"}<RequiredMark on={requiresField(phoneField)} />
              </label>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className={inputClass(!!fieldErrors.phone)}
                placeholder="Digite o telefone/WhatsApp"
              />
              {fieldErrors.phone && (
                <p className="text-xs text-status-critical font-medium">{fieldErrors.phone}</p>
              )}
            </div>
          )}
          {customFields.map((f) => {
            const key = (f.key ?? "").trim();
            if (!key) return null;
            const inputType =
              (f.type ?? "text").trim() === "date"
                ? "date"
                : (f.type ?? "text").trim() === "number"
                  ? "number"
                  : "text";
            return (
              <div key={key} className="space-y-1">
                <label className="text-xs font-bold text-foreground">
                  {f.label || key}<RequiredMark on={requiresField(f)} />
                </label>
                <input
                  type={inputType}
                  value={customValues[key] ?? ""}
                  onChange={(e) => setCustomValues((prev) => ({ ...prev, [key]: e.target.value }))}
                  className={inputClass(!!fieldErrors[key])}
                  placeholder={`Digite ${f.label || key}`}
                />
                {fieldErrors[key] && <p className="text-xs text-status-critical font-medium">{fieldErrors[key]}</p>}
              </div>
            );
          })}
          <div className="flex justify-end">
            <Button type="button" size="sm" onClick={handleSaveFields} disabled={isSavingFields || !item.party_id}>
              {isSavingFields ? "Salvando..." : isFormOnly ? "Enviar dados (sem anexo)" : "Salvar dados"}
            </Button>
          </div>
        </div>
      )}

      {isFormOnly ? (
        (item.status === "UPLOADED" && (
          <p className="text-xs text-status-ok font-medium">
            ✓ Dados enviados sem anexo — aguardando verificação da imobiliária.
          </p>
        ))
      ) : (
        (item.status === "PENDING" || item.status === "REJECTED" || item.status === "UPLOADED") && (
          <div className="space-y-2">
            {!canUpload && (
              <div className="rounded-xl border border-status-warning/30 bg-status-warning-soft px-3 py-2">
                <p className="text-xs text-status-warning font-medium">
                  Para enviar o arquivo, preencha e salve {missingLabels.length === 1 ? "o campo" : "os campos"}: {missingLabels.join(", ")}.
                </p>
              </div>
            )}
            <FileDropzone
              className="mt-1"
              currentFile={
                item.status === "UPLOADED" && item.file_url
                  ? { name: item.name, url: withGatewayToken(toGatewayUrl(toPortalOwnedFileUrl(item.file_url)), getPortalAccessToken()) }
                  : null
              }
              disabled={!canUpload}
              maxSize={portalService.maxUploadBytes}
              onUpload={async (file) => onUpload(item.id, file)}
            />
          </div>
        )
      )}
    </div>
  );
}
