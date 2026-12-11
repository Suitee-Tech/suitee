import { useState, useCallback, useMemo, useEffect } from "react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { ChecklistItemDTO, DealDTO } from "../../../shared/services/deal.service";
import { PortalPartyFieldsUpdateRequest, portalService } from "../services/portal.service";
import { parseCpfCnpj, isValidCpfCnpj } from "../../../shared/utils/masks";
import { toPortalOwnedFileUrl } from "../services/portal-content";
import { toGatewayUrl } from "../../../shared/services/api";

export interface UseChecklistRowOptions {
  item: ChecklistItemDTO;
  onUpload: (id: string, file: File) => void;
  onUpdatePartyFields: (id: string, req: PortalPartyFieldsUpdateRequest) => Promise<void>;
  dealParties?: DealDTO["parties"];
}

const requiresField = (f?: { required?: boolean }): boolean => !!f?.required;
const isFilled = (v: string): boolean => v.trim() !== "";

export function useChecklistRow({ item, onUpdatePartyFields, dealParties }: UseChecklistRowOptions) {
  const [viewerOpen, setViewerOpen] = useState(false);
  const [isSavingFields, setIsSavingFields] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [fullName, setFullName] = useState("");
  const [cpf, setCpf] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [phone, setPhone] = useState("");
  const [customValues, setCustomValues] = useState<Record<string, string>>({});

  const viewerUrl = useMemo(() => {
    if (!item.file_url) return "";
    // O arquivo do checklist é gravado com a rota de OPERADOR
    // (`/api/v1/deals/:id/checklist/:itemId/download`, gate `deals:read`), que o
    // cliente não atravessa. A rota do portal autoriza pela identidade dele.
    const portalUrl = toPortalOwnedFileUrl(item.file_url);
    return toGatewayUrl(portalUrl);
  }, [item.file_url]);

  const partyId = item.party_id;
  const myParty = useMemo(
    () => (dealParties || []).find((p) => p.id === partyId),
    [dealParties, partyId],
  );

  // Memoizado: `item.requested_fields ?? []` cria um array NOVO a cada render
  // e, como `customFields` e o effect de seed dependem dele, o formulário
  // re-seedava os campos a cada tecla — apagando o que o cliente digitava.
  const requestedFields = useMemo(() => item.requested_fields ?? [], [item.requested_fields]);

  const baseField = useCallback(
    (key: string) => requestedFields.find((f) => (f.key ?? "").trim() === key),
    [requestedFields],
  );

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
  }, [
    myParty?.name,
    myParty?.document,
    myParty?.birth_date,
    myParty?.phone,
    myParty?.custom_fields,
    customFields,
  ]);

  // Labels dos campos obrigatórios ainda NÃO salvos na parte. Baseia-se na
  // parte PERSISTIDA (myParty), não no formulário — preserva a semântica
  // "salvar antes de enviar" e evita 422 no backend.
  const missingRequiredPersistedLabels = useCallback((): string[] => {
    const labels: string[] = [];
    if (fullNameField && requiresField(fullNameField) && !isFilled(myParty?.name ?? ""))
      labels.push("Nome completo");
    if (cpfField && requiresField(cpfField) && !isFilled(myParty?.document ?? ""))
      labels.push(cpfField.label || "CPF");
    if (birthField && requiresField(birthField) && !isFilled(myParty?.birth_date ?? ""))
      labels.push("Data de nascimento");
    if (phoneField && requiresField(phoneField) && !isFilled(myParty?.phone ?? ""))
      labels.push(phoneField.label || "Telefone/WhatsApp");
    for (const f of customFields) {
      const key = (f.key ?? "").trim();
      if (!key) continue;
      if (requiresField(f) && !isFilled(myParty?.custom_fields?.[key] ?? ""))
        labels.push(f.label || key);
    }
    return labels;
  }, [fullNameField, cpfField, birthField, phoneField, customFields, myParty]);

  // Valida o formulário e devolve erros por campo (chave do campo → mensagem).
  const validateForm = useCallback((): Record<string, string> => {
    const errs: Record<string, string> = {};
    if (fullNameField && requiresField(fullNameField) && !isFilled(fullName))
      errs.full_name = "Campo obrigatório";
    if (cpfField) {
      if (requiresField(cpfField) && !isFilled(cpf)) errs.cpf = "Campo obrigatório";
      else if (isFilled(cpf) && !isValidCpfCnpj(cpf)) errs.cpf = "CPF/CNPJ inválido";
    }
    if (birthField && requiresField(birthField) && !isFilled(birthDate))
      errs.birth_date = "Campo obrigatório";
    if (phoneField && requiresField(phoneField) && !isFilled(phone))
      errs.phone = "Campo obrigatório";
    for (const f of customFields) {
      const key = (f.key ?? "").trim();
      if (!key) continue;
      if (requiresField(f) && !isFilled(customValues[key] ?? "")) errs[key] = "Campo obrigatório";
    }
    return errs;
  }, [
    fullNameField,
    cpfField,
    birthField,
    phoneField,
    customFields,
    fullName,
    cpf,
    birthDate,
    phone,
    customValues,
  ]);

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

  const handleSaveFields = useCallback(async (): Promise<boolean> => {
    if (!item.party_id) return false;
    const errs = validateForm();
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return false;
    setIsSavingFields(true);
    try {
      const requestedCustomValues: Record<string, string> = {};
      for (const f of customFields) {
        const key = (f.key ?? "").trim();
        if (key && customValues[key] !== undefined) {
          requestedCustomValues[key] = customValues[key];
        }
      }
      await onUpdatePartyFields(item.id, {
        ...(fullNameField ? { name: fullName.trim() || undefined } : {}),
        ...(cpfField ? { document: parseCpfCnpj(cpf) || undefined } : {}),
        ...(birthField ? { birth_date: birthDate.trim() || undefined } : {}),
        ...(phoneField ? { phone: phone.trim() || undefined } : {}),
        ...(Object.keys(requestedCustomValues).length > 0 ? { custom_fields: requestedCustomValues } : {}),
      });
      toast.success(
        isFormOnly
          ? "Dados enviados — não é necessário anexar arquivo."
          : "Dados atualizados.",
      );
      return true;
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      toast.error("Não foi possível salvar os dados." + (msg ? " " + msg : ""));
      return false;
    } finally {
      setIsSavingFields(false);
    }
  }, [
    item.party_id,
    item.id,
    validateForm,
    onUpdatePartyFields,
    fullNameField,
    cpfField,
    birthField,
    phoneField,
    customFields,
    fullName,
    cpf,
    birthDate,
    phone,
    customValues,
    isFormOnly,
  ]);

  return {
    // viewer
    viewerOpen,
    setViewerOpen,
    viewerUrl,
    // party / fields
    myParty,
    requestedFields,
    fullNameField,
    cpfField,
    birthField,
    phoneField,
    customFields,
    isFormOnly,
    // form state
    fullName,
    setFullName,
    cpf,
    setCpf,
    birthDate,
    setBirthDate,
    phone,
    setPhone,
    customValues,
    setCustomValues,
    fieldErrors,
    isSavingFields,
    // derived
    cpfInvalid,
    missingLabels,
    canUpload,
    showFields,
    hasRequired,
    // helpers
    requiresField,
    inputClass,
    handleSaveFields,
    // service constant
    maxUploadBytes: portalService.maxUploadBytes,
  };
}
