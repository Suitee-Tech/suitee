import { clsx } from "clsx";
import { CheckCircle2, Clock, FileText, XCircle } from "lucide-react";
import { Button } from "../../../../shared/ui/button";
import { DocumentViewerDialog } from "../../../../shared/components/DocumentViewerDialog";
import { FileDropzone } from "../FileDropzone";
import { DocumentInput } from "../../../../shared/ui/document-input";
import { ChecklistItemDTO, DealDTO } from "../../../../shared/services/deal.service";
import { PortalPartyFieldsUpdateRequest } from "../../services/portal.service";
import { fetchPortalContent, toPortalOwnedFileUrl } from "../../services/portal-content";
import { withGatewayToken, toGatewayUrl } from "../../../../shared/services/api";
import { getPortalAccessToken } from "../../services/portal-api";
import { CHECKLIST_CATEGORY_LABELS } from "../../../../shared/data";
import { useChecklistRow } from "../../hooks/useChecklistRow";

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
  const {
    viewerOpen,
    setViewerOpen,
    viewerUrl,
    fullNameField,
    cpfField,
    birthField,
    phoneField,
    customFields,
    isFormOnly,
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
    cpfInvalid,
    missingLabels,
    canUpload,
    showFields,
    hasRequired,
    requiresField,
    inputClass,
    handleSaveFields,
    maxUploadBytes,
  } = useChecklistRow({ item, onUpload, onUpdatePartyFields, dealParties });

  const currentFileUrl =
    item.status === "UPLOADED" && item.file_url
      ? withGatewayToken(toGatewayUrl(toPortalOwnedFileUrl(item.file_url)), getPortalAccessToken())
      : null;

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
            const rawType = (f.type ?? "text").trim();
            const inputType =
              rawType === "date" ? "date" : rawType === "number" ? "number" : "text";
            const placeholderLabel = f.label || key;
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
                  placeholder={"Digite " + placeholderLabel}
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
        item.status === "UPLOADED" && (
          <p className="text-xs text-status-ok font-medium">
            ✓ Dados enviados sem anexo — aguardando verificação da imobiliária.
          </p>
        )
      ) : (
        (item.status === "PENDING" || item.status === "REJECTED" || item.status === "UPLOADED") && (
          <div className="space-y-2">
            {!canUpload && (
              <div className="rounded-xl border border-status-warning/30 bg-status-warning-soft px-3 py-2">
                <p className={clsx("text-xs text-status-warning font-medium")}>
                  Para enviar o arquivo, preencha e salve {missingLabels.length === 1 ? "o campo" : "os campos"}: {missingLabels.join(", ")}.
                </p>
              </div>
            )}
            <FileDropzone
              className="mt-1"
              currentFile={
                currentFileUrl ? { name: item.name, url: currentFileUrl } : null
              }
              disabled={!canUpload}
              maxSize={maxUploadBytes}
              onUpload={async (file) => onUpload(item.id, file)}
            />
          </div>
        )
      )}
    </div>
  );
}
