import { useEffect, useState } from "react";
import { clsx } from "clsx";
import { AlertTriangle, CheckCircle2, Clock, FileText, Pencil, XCircle } from "lucide-react";
import { Badge } from "../../../../shared/ui/badge";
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
import { formatISODateBR } from "../../../../shared/utils/format";
import { useChecklistRow } from "../../hooks/useChecklistRow";

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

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

  const [editingFields, setEditingFields] = useState(false);

  useEffect(() => {
    setEditingFields(false);
  }, [item.id, item.status]);

  const hasFieldErrors = Object.keys(fieldErrors).length > 0;
  const fieldsExpanded = isFormOnly
    ? item.status === "PENDING" || item.status === "REJECTED" || editingFields || hasFieldErrors
    : !canUpload || editingFields || hasFieldErrors;

  const currentFileUrl =
    item.status === "UPLOADED" && item.file_url
      ? withGatewayToken(toGatewayUrl(toPortalOwnedFileUrl(item.file_url)), getPortalAccessToken())
      : null;

  const fileMetadata = [
    item.file_name,
    formatFileSize(item.file_size),
    item.uploaded_at ? `Enviado em ${formatISODateBR(item.uploaded_at)}` : "",
    item.status === "APPROVED" && item.reviewed_at ? `Aprovado em ${formatISODateBR(item.reviewed_at)}` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  const savedFieldLabels = [
    fullNameField ? "Nome" : null,
    cpfField ? cpfField.label || "CPF" : null,
    birthField ? "Nascimento" : null,
    phoneField ? phoneField.label || "Telefone" : null,
    ...customFields.map((f) => f.label || f.key),
  ].filter((label): label is string => Boolean(label));

  return (
    <div
      className={clsx(
        "flex flex-col gap-3 rounded-2xl border bg-card p-4 transition-colors",
        item.status === "REJECTED"
          ? "border-status-critical/40 bg-status-critical-soft/15"
          : item.status === "APPROVED"
            ? "border-status-ok/30"
            : "border-border",
      )}
    >
      <div className="flex items-start gap-3 min-w-0">
        <div className="mt-0.5 shrink-0">
          {item.status === "APPROVED" && <CheckCircle2 className="h-5 w-5 text-status-ok" />}
          {item.status === "UPLOADED" && <Clock className="h-5 w-5 text-status-info" />}
          {item.status === "PENDING" && <FileText className="h-5 w-5 text-status-warning" />}
          {item.status === "REJECTED" && <XCircle className="h-5 w-5 text-status-critical" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="text-sm font-bold leading-snug text-foreground">{item.name}</p>
            {item.status === "APPROVED" && <Badge variant="success">Aprovado</Badge>}
            {item.status === "UPLOADED" && <Badge variant="info">Em conferência</Badge>}
            {item.status === "PENDING" && <Badge variant="warning">Pendente</Badge>}
            {item.status === "REJECTED" && <Badge variant="critical">Correção solicitada</Badge>}
          </div>
          {item.description && (
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{item.description}</p>
          )}
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-caption text-muted-foreground">
            <Badge variant="neutral">
              {CHECKLIST_CATEGORY_LABELS[item.category as keyof typeof CHECKLIST_CATEGORY_LABELS] || item.category}
            </Badge>
            <Badge variant={item.required ? "warning" : "outline"}>
              {item.required ? "Obrigatório" : "Opcional"}
            </Badge>
            {isFormOnly && <Badge variant="info">Apenas preenchimento</Badge>}
            {fileMetadata && <span className="truncate text-micro text-muted-foreground">{fileMetadata}</span>}
          </div>

          {item.status === "REJECTED" && (
            <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-status-critical/30 bg-status-critical-soft/50 px-3 py-2">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-status-critical" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-xs font-bold text-status-critical">
                  Reenvio necessário{item.rejection_reason ? ":" : ""}
                </p>
                <p className="mt-0.5 text-xs text-foreground">
                  {item.rejection_reason || "A imobiliária solicitou o reenvio deste documento."}
                </p>
              </div>
            </div>
          )}

          {item.status === "APPROVED" && item.file_url && (
            <Button
              type="button"
              variant="link"
              size="sm"
              onClick={() => setViewerOpen(true)}
              className="mt-2 h-auto p-0 text-xs font-bold text-status-ok hover:text-status-ok"
            >
              Visualizar documento enviado
            </Button>
          )}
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
        </div>
      </div>

      {showFields && !fieldsExpanded && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-foreground">
              {item.status === "APPROVED" ? "Dados confirmados" : "Dados preenchidos e salvos"}
            </p>
            {savedFieldLabels.length > 0 && (
              <p className="truncate text-micro text-muted-foreground">{savedFieldLabels.join(", ")}</p>
            )}
          </div>
          {item.status !== "APPROVED" && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setEditingFields(true)}
              className="h-7 gap-1 text-xs font-bold text-primary hover:bg-primary/10"
            >
              <Pencil className="h-3 w-3" /> Editar dados
            </Button>
          )}
        </div>
      )}

      {showFields && fieldsExpanded && (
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
              <label htmlFor={`checklist-${item.id}-full-name`} className="text-xs font-bold text-foreground">
                Nome completo<RequiredMark on={requiresField(fullNameField)} />
              </label>
              <input
                id={`checklist-${item.id}-full-name`}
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
              <label htmlFor={`checklist-${item.id}-cpf`} className="text-xs font-bold text-foreground">
                {cpfField.label || "CPF"}<RequiredMark on={requiresField(cpfField)} />
              </label>
              <DocumentInput
                id={`checklist-${item.id}-cpf`}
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
              <label htmlFor={`checklist-${item.id}-birth-date`} className="text-xs font-bold text-foreground">
                Data de nascimento<RequiredMark on={requiresField(birthField)} />
              </label>
              <input
                id={`checklist-${item.id}-birth-date`}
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
              <label htmlFor={`checklist-${item.id}-phone`} className="text-xs font-bold text-foreground">
                {phoneField.label || "Telefone/WhatsApp"}<RequiredMark on={requiresField(phoneField)} />
              </label>
              <input
                id={`checklist-${item.id}-phone`}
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
          <div className="flex justify-end gap-2">
            {editingFields && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setEditingFields(false)}
                disabled={isSavingFields}
              >
                Recolher
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              onClick={async () => {
                if (await handleSaveFields()) {
                  setEditingFields(false);
                }
              }}
              disabled={isSavingFields || !item.party_id}
            >
              {isSavingFields ? "Salvando..." : isFormOnly ? "Enviar dados (sem anexo)" : "Salvar dados"}
            </Button>
          </div>
        </div>
      )}

      {isFormOnly ? (
        item.status === "UPLOADED" && (
          <p className="text-xs font-medium text-status-info">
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
                currentFileUrl ? { name: item.file_name || item.name, url: currentFileUrl } : null
              }
              onPreviewCurrentFile={currentFileUrl ? () => setViewerOpen(true) : undefined}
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
