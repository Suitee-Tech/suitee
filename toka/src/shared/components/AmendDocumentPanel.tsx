import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import {
  Check,
  FileSignature,
  FileText,
  Loader2,
  Maximize2,
  Minimize2,
  Pencil,
  RefreshCw,
  Upload,
} from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { SuperDocEditor, type SuperDocRef } from "@superdoc-dev/react";
import "@superdoc-dev/react/style.css";

import { ContractStatus, type Contract } from "../contracts/types";
import { contractService } from "../services/contract.service";
import { templateService, type ContractTemplate } from "../services/template.service";
import {
  base64ToFile,
  extractDocxTemplateVariables,
  fileToBase64,
  fillDocxTemplate,
} from "../utils/docx";
import { useContractVariableData } from "../hooks/useContractVariableData";
import { useOptionalAuthUser } from "../context/AuthUserContext";
import { PreviewVariableForm } from "./contract-editor/PreviewVariableForm";
import {
  ensureSuperDocTheme,
  localizeSuperDocUi,
  resetSuperDocScrollToTop,
  SUPERDOC_AMEND_UI_CONFIG,
  SUPERDOC_DISPLAY_FONT,
  SUPERDOC_MEASUREMENT_UNIT,
  SUPERDOC_ZOOM_CONFIG,
} from "./contract-editor/superdocConfig";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "../ui/sheet";
import { Button } from "../ui/button";
import { MoneyInput } from "../ui/money-input";
import { NativeSelect } from "../ui/native-select";
import { addMonthsClamped } from "../lib/finance/rentalProration";
import { formatDateISOBRT } from "../utils/format";
import { READJUST_INDEX_OPTIONS } from "./ReadjustContractPanel";

/**
 * Painel lateral do aditivo.
 *
 * O fluxo anterior pedia apenas um texto de motivo e criava um aditivo que
 * herdava o documento do contrato original — ou seja, o aditivo não tinha
 * documento próprio, e o que ia para assinatura era o contrato antigo.
 *
 * Aqui o aditivo nasce COM documento, por um de dois caminhos:
 *  - upload de um arquivo .docx
 *  - novo documento criado no editor a partir de um modelo, com as MESMAS
 *    variáveis do editor de contrato da esteira (`fillDocxTemplate` +
 *    `PreviewVariableForm`), para os dois não divergirem.
 *
 * Em ambos o documento é enviado no próprio `amend` (o backend já aceita
 * `content` e o usa como corpo do aditivo) e segue para o fluxo de assinatura
 * da tela do contrato, onde fica o acompanhamento.
 */
interface AmendDocumentPanelProps {
  open: boolean;
  onClose: () => void;
  contract: Contract;
  mode?: "create" | "edit";
  preset?: "amend" | "renew";
  onCompleted?: (amendment: Contract, reviewSignature: boolean) => void;
}

type Source = "upload" | "template" | "current" | null;

const MAX_DOCX_BYTES = 10 * 1024 * 1024;

function toDateInput(value?: string | null): string {
  if (!value) return "";
  const iso = value.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : "";
}

function defaultRenewalStart(contract: Contract): string {
  const prevEnd = toDateInput(contract.end_date);
  if (prevEnd) {
    const [y, m, d] = prevEnd.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    dt.setUTCDate(dt.getUTCDate() + 1);
    return dt.toISOString().slice(0, 10);
  }
  return formatDateISOBRT();
}

export function AmendDocumentPanel({ open, onClose, contract, mode = "create", preset = "amend", onCompleted }: AmendDocumentPanelProps) {
  const editing = mode === "edit";
  const isRental = contract.type === "RENT" || contract.type === "locacao";
  const isRenewal = !editing && isRental && preset === "renew";
  const navigate = useNavigate();
  const editorRef = useRef<SuperDocRef>(null);
  const authUser = useOptionalAuthUser();
  const editorUser = useMemo(
    () => ({
      name: authUser?.fullname || [authUser?.firstname, authUser?.lastname].filter(Boolean).join(" ") || "Operador",
      email: authUser?.email || "operador@suitee.com",
    }),
    [authUser?.email, authUser?.firstname, authUser?.fullname, authUser?.lastname],
  );

  const [source, setSource] = useState<Source>(null);
  const [reason, setReason] = useState("");
  const [newStartDate, setNewStartDate] = useState("");
  const [newEndDate, setNewEndDate] = useState("");
  const [newValue, setNewValue] = useState<number | undefined>(undefined);
  const [adjustIndex, setAdjustIndex] = useState("");
  const [securityDeposit, setSecurityDeposit] = useState<number | undefined>(undefined);
  const [clearSecurityDeposit, setClearSecurityDeposit] = useState(false);
  const [releasedGuarantorIds, setReleasedGuarantorIds] = useState<string[]>([]);

  const existingGuarantors = useMemo(
    () => (contract.signatories ?? []).filter((s) => s.role === "fiador"),
    [contract.signatories],
  );
  const hasExistingDeposit = Boolean(
    (contract.security_deposit ?? 0) > 0 ||
      (contract.guarantee?.type === "CAUCAO" && contract.guarantee?.subtype === "DINHEIRO"),
  );

  const variableOverrides = useMemo(
    () =>
      editing
        ? undefined
        : {
            ...(newStartDate ? { start_date: `${newStartDate}T00:00:00Z` } : {}),
            ...(newEndDate ? { end_date: `${newEndDate}T00:00:00Z` } : {}),
            ...(newValue && newValue > 0 ? { value: newValue } : {}),
            ...(adjustIndex.trim() ? { adjust_index: adjustIndex.trim() } : {}),
            ...(securityDeposit && securityDeposit > 0 ? { security_deposit: securityDeposit } : {}),
          },
    [editing, newStartDate, newEndDate, newValue, adjustIndex, securityDeposit],
  );

  // Só carrega o contexto quando o painel está aberto: não faz sentido gastar
  // requisições de negócio, imóvel, partes e corretores com o painel fechado.
  const { data: variableData } = useContractVariableData(open ? contract : null, variableOverrides);

  // Upload
  const [uploadName, setUploadName] = useState<string | null>(null);
  const [uploadBase64, setUploadBase64] = useState<string | null>(null);

  // Modelo
  const [templates, setTemplates] = useState<ContractTemplate[]>([]);
  const [loadingTemplates, setLoadingTemplates] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<ContractTemplate | null>(null);
  const [editorFile, setEditorFile] = useState<File | null>(null);
  const [variableFormOpen, setVariableFormOpen] = useState(false);
  const [variableKeys, setVariableKeys] = useState<string[]>([]);
  const [appliedVariables, setAppliedVariables] = useState(false);
  const [isFullScreen, setIsFullScreen] = useState(false);

  const [submitting, setSubmitting] = useState(false);

  const reset = useCallback(() => {
    setSource(null);
    setReason("");
    setNewStartDate("");
    setNewEndDate("");
    setNewValue(undefined);
    setAdjustIndex("");
    setSecurityDeposit(undefined);
    setClearSecurityDeposit(false);
    setReleasedGuarantorIds([]);
    setUploadName(null);
    setUploadBase64(null);
    setSelectedTemplate(null);
    setEditorFile(null);
    setVariableFormOpen(false);
    setVariableKeys([]);
    setAppliedVariables(false);
    setIsFullScreen(false);
  }, []);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      const editFilename = contract.amends_contract_id ? "aditivo.docx" : "contrato.docx";
      setSource("upload");
      setUploadName(editFilename);
      setUploadBase64(contract.content);
      setEditorFile(base64ToFile(contract.content, editFilename));
      return;
    }
    setAdjustIndex(contract.adjust_index || "");
    const currentContractValue = contract.value ?? 0;
    setNewValue(currentContractValue > 0 ? currentContractValue : undefined);
    setSecurityDeposit(contract.security_deposit && contract.security_deposit > 0 ? contract.security_deposit : undefined);
    setClearSecurityDeposit(false);
    setReleasedGuarantorIds([]);
    if (preset === "renew" && (contract.type === "RENT" || contract.type === "locacao")) {
      const start = defaultRenewalStart(contract);
      setReason("Renovação contratual");
      setNewStartDate(start);
      setNewEndDate(addMonthsClamped(start, 12));
    } else {
      setNewStartDate("");
      setNewEndDate("");
    }
  }, [open, editing, preset, contract]);

  const applyRenewalDuration = (months: number) => {
    const baseStart = newStartDate || defaultRenewalStart(contract);
    if (!newStartDate) setNewStartDate(baseStart);
    setNewEndDate(addMonthsClamped(baseStart, months));
  };

  const loadTemplates = useCallback(async () => {
    setLoadingTemplates(true);
    try {
      setTemplates(await templateService.list());
    } catch {
      toast.error("Não foi possível carregar os modelos de contrato.");
      setTemplates([]);
    } finally {
      setLoadingTemplates(false);
    }
  }, []);

  const handleFile = async (file: File) => {
    if (!file.name.toLowerCase().endsWith(".docx")) {
      toast.error("Envie um arquivo .docx.");
      return;
    }
    if (file.size > MAX_DOCX_BYTES) {
      toast.error("O arquivo passa de 10 MB.");
      return;
    }
    try {
      const base64 = await fileToBase64(file);
      setUploadName(file.name);
      setUploadBase64(base64);
      setEditorFile(file);
    } catch {
      toast.error("Não foi possível ler o documento. Tente novamente.");
    }
  };

  const handlePickTemplate = (template: ContractTemplate) => {
    setSelectedTemplate(template);
    setAppliedVariables(false);
    setEditorFile(base64ToFile(template.content, `${template.name}.docx`));

    // Mesmas variáveis do editor da esteira: as declaradas no modelo mais as
    // que o próprio documento usa.
    const keys = Array.from(
      new Set([...(template.variables || []), ...extractDocxTemplateVariables(template.content, variableData)]),
    );
    setVariableKeys(keys);
    // Sem variáveis não há o que preencher: vai direto para o documento.
    setVariableFormOpen(keys.length > 0);
    setAppliedVariables(keys.length === 0);
  };

  const handleVariableConfirm = (finalData: Record<string, unknown>) => {
    if (!selectedTemplate) return;
    try {
      const filled = fillDocxTemplate(selectedTemplate.content, finalData);
      setEditorFile(base64ToFile(filled, `Aditivo_${selectedTemplate.name}.docx`));
      setAppliedVariables(true);
      setVariableFormOpen(false);
      toast.success("Variáveis aplicadas ao documento.");
    } catch (error) {
      const detail = (error as { properties?: { errors?: { properties?: { explanation?: string }; message?: string }[] } })
        ?.properties?.errors?.map((item) => item.properties?.explanation || item.message).join(", ");
      toast.error(detail ? `Erro no modelo: ${detail}` : "Erro ao aplicar as variáveis do modelo.");
    }
  };

  const contentFromEditor = async (): Promise<string | null> => {
    const instance = editorRef.current?.getInstance?.();
    if (instance?.exportEditorsToDOCX) {
      const blobs = await instance.exportEditorsToDOCX();
      if (blobs?.length) {
        // Preserva o data URL inteiro: o prefixo `data:...` é o que diz ao renderizador
        // do backend que o conteúdo é um DOCX.
        return await fileToBase64(blobs[0]);
      }
    }
    if (!editing && source === "upload" && uploadBase64) {
      return uploadBase64;
    }
    return null;
  };

  const temDocumento =
    (source === "upload" && Boolean(uploadBase64)) ||
    (source === "template" && Boolean(editorFile)) ||
    (source === "current" && Boolean(contract.content));

  const podeEditar = editing ? contract.status !== ContractStatus.SIGNED && !contract.termination : true;
  const podeEnviar =
    editing && contract.status === ContractStatus.DRAFT && !contract.signature_locked_at;

  const canSubmit =
    podeEditar &&
    (editing || Boolean(reason.trim())) &&
    !variableFormOpen &&
    !submitting &&
    temDocumento;

  const handleSubmit = async (reviewSignature = false) => {
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      const content =
        source === "current" && !editing
          ? contract.content
          : await contentFromEditor();
      if (!content) {
        toast.error("Não foi possível obter o documento do aditivo.");
        return;
      }

      const nextSignatories =
        !editing && releasedGuarantorIds.length > 0
          ? (contract.signatories ?? []).filter((s) => !releasedGuarantorIds.includes(s.id))
          : undefined;
      const created = editing
        ? await contractService.update(contract.id, { content })
        : await contractService.amend(contract.id, {
            reason: reason.trim(),
            content,
            ...(newStartDate ? { start_date: `${newStartDate}T00:00:00Z` } : {}),
            ...(newEndDate ? { end_date: `${newEndDate}T00:00:00Z` } : {}),
            ...(newValue && newValue > 0 ? { value: newValue } : {}),
            ...(adjustIndex.trim() ? { adjust_index: adjustIndex.trim() } : {}),
            ...(clearSecurityDeposit
              ? { clear_security_deposit: true }
              : securityDeposit && securityDeposit > 0
                ? { security_deposit: securityDeposit }
                : {}),
            ...(nextSignatories ? { signatories: nextSignatories } : {}),
          });
      toast.success(editing ? "Documento salvo." : isRenewal ? "Renovação / aditivo criado." : "Aditivo criado.");
      reset();
      onClose();
      if (!editing) navigate(`/contratos/${created.id}`);
      onCompleted?.(created, reviewSignature);
    } catch (err: unknown) {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      toast.error(message || (editing ? "Erro ao salvar documento." : "Erro ao criar aditivo."));
    } finally {
      setSubmitting(false);
    }
  };

  const escolheuDocumento =
    source === "upload" ? Boolean(uploadBase64) : source === "current" ? Boolean(contract.content) : Boolean(selectedTemplate);
  const steps: { id: string; label: string; done: boolean }[] = [
    { id: "doc", label: "Documento", done: escolheuDocumento },
    { id: "reason", label: "Motivo", done: Boolean(reason.trim()) },
  ];

  return (
    <Sheet
      open={open}
      onOpenChange={(next: boolean) => {
        if (!next && !submitting) {
          reset();
          onClose();
        }
      }}
    >
      <SheetContent
        side="right"
        expandable
        expandedWidth="sm:max-w-5xl"
        className={clsx("w-full gap-0 overflow-hidden p-0 sm:max-w-2xl", isFullScreen && "sm:max-w-none")}
      >
        <div className="flex items-start gap-3 border-b border-border px-6 py-4 pr-14">
          <div className="min-w-0 flex-1">
            <SheetTitle className="flex items-center gap-2 text-xl font-bold text-foreground">
              <FileSignature className="h-5 w-5 shrink-0 text-primary-600" />
              {editing ? "Editar documento" : isRenewal ? "Renovar contrato / Aditivo" : "Criar aditivo"}
            </SheetTitle>
            <SheetDescription className="mt-1">
              {editing
                ? "Revise o documento e salve as alterações antes de conferir os signatários e enviar para assinatura."
                : "Defina o motivo, novos termos (se houver) e o documento do aditivo para assinatura."}
            </SheetDescription>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 py-4">
          {!editing && <ol className="flex items-center gap-3 text-xs">
            {steps.map((step, index) => (
              <li key={step.id} className="flex items-center gap-2">
                <span
                  className={clsx(
                    "flex h-5 w-5 items-center justify-center rounded-full border text-micro font-bold",
                    step.done
                      ? "border-status-ok/30 bg-status-ok-soft text-status-ok"
                      : "border-border bg-muted text-muted-foreground",
                  )}
                >
                  {step.done ? <Check className="h-3 w-3" /> : index + 1}
                </span>
                <span className={clsx(step.done ? "text-foreground" : "text-muted-foreground")}>{step.label}</span>
                {index < steps.length - 1 && <span className="text-muted-foreground/40">›</span>}
              </li>
            ))}
          </ol>}

          {!editing && (
            <section className="space-y-3 rounded-xl border border-border bg-muted/40 p-4">
              <div>
                <label htmlFor="amend-reason" className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-foreground">
                  Motivo do aditivo *
                </label>
                <textarea
                  id="amend-reason"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  rows={2}
                  placeholder="Ex.: prorrogação de prazo por 12 meses; mudança de fiador"
                  className="w-full resize-none rounded-lg border border-border bg-card px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary-500"
                />
              </div>

              {isRental && (
                <div className="space-y-3 pt-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                      Termos de vigência e reajuste <span className="font-normal text-muted-foreground normal-case">(opcional)</span>
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[12, 24, 30, 36].map((months) => (
                        <button
                          key={months}
                          type="button"
                          onClick={() => applyRenewalDuration(months)}
                          className="rounded-full border border-border bg-card px-2.5 py-0.5 text-caption font-semibold text-foreground hover:border-primary hover:text-primary"
                        >
                          +{months}m
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="amend-start-date" className="mb-1 block text-xs font-medium text-muted-foreground">
                        Nova data de início
                      </label>
                      <input
                        id="amend-start-date"
                        type="date"
                        value={newStartDate}
                        onChange={(event) => setNewStartDate(event.target.value)}
                        className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary-500"
                      />
                    </div>
                    <div>
                      <label htmlFor="amend-end-date" className="mb-1 block text-xs font-medium text-muted-foreground">
                        Nova data de término
                      </label>
                      <input
                        id="amend-end-date"
                        type="date"
                        value={newEndDate}
                        onChange={(event) => setNewEndDate(event.target.value)}
                        className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary-500"
                      />
                    </div>
                    <div>
                      <label htmlFor="amend-value" className="mb-1 block text-xs font-medium text-muted-foreground">
                        Novo valor mensal
                      </label>
                      <MoneyInput
                        id="amend-value"
                        withSymbol
                        fractionDigits={2}
                        placeholder="R$ 0,00"
                        value={newValue}
                        onChange={setNewValue}
                        className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary-500"
                      />
                    </div>
                    <div>
                      <label htmlFor="amend-adjust-index" className="mb-1 block text-xs font-medium text-muted-foreground">
                        Índice de reajuste
                      </label>
                      <NativeSelect
                        id="amend-adjust-index"
                        value={adjustIndex}
                        onChange={(event) => setAdjustIndex(event.target.value)}
                      >
                        <option value="">Manter atual</option>
                        {READJUST_INDEX_OPTIONS.map((idx) => (
                          <option key={idx} value={idx}>
                            {idx === "IGPM" ? "IGP-M" : idx === "OUTROS" ? "Outros" : idx}
                          </option>
                        ))}
                        {adjustIndex &&
                          !READJUST_INDEX_OPTIONS.includes(
                            adjustIndex as (typeof READJUST_INDEX_OPTIONS)[number],
                          ) && <option value={adjustIndex}>{adjustIndex}</option>}
                      </NativeSelect>
                    </div>
                    <div className="sm:col-span-2 space-y-2">
                      <label htmlFor="amend-deposit" className="mb-1 block text-xs font-medium text-muted-foreground">
                        Nova garantia / caução (opcional)
                      </label>
                      <MoneyInput
                        id="amend-deposit"
                        withSymbol
                        fractionDigits={2}
                        placeholder={clearSecurityDeposit ? "Caução será encerrada (R$ 0,00)" : "Manter atual"}
                        value={clearSecurityDeposit ? undefined : securityDeposit}
                        disabled={clearSecurityDeposit}
                        onChange={setSecurityDeposit}
                        className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary-500 disabled:opacity-60 sm:max-w-xs"
                      />
                      {hasExistingDeposit && (
                        <label className="flex items-start gap-2 text-xs text-foreground cursor-pointer">
                          <input
                            type="checkbox"
                            checked={clearSecurityDeposit}
                            onChange={(event) => {
                              const next = event.target.checked;
                              setClearSecurityDeposit(next);
                              if (next) setSecurityDeposit(undefined);
                            }}
                            className="mt-0.5"
                          />
                          <span>
                            Encerrar/zerar caução em dinheiro neste aditivo (ex.: troca para seguro-fiança, fiador ou garantia digital).
                          </span>
                        </label>
                      )}
                      {existingGuarantors.length > 0 && (
                        <div className="rounded-lg border border-border bg-card p-3 space-y-2">
                          <p className="text-xs font-semibold text-foreground">Fiador(es) vinculados</p>
                          <p className="text-caption text-muted-foreground">
                            Marque para exonerar o fiador neste aditivo (a exoneração formal deve constar no texto assinado).
                          </p>
                          {existingGuarantors.map((g) => {
                            const checked = releasedGuarantorIds.includes(g.id);
                            return (
                              <label key={g.id} className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(event) => {
                                    setReleasedGuarantorIds((prev) =>
                                      event.target.checked ? [...prev, g.id] : prev.filter((item) => item !== g.id),
                                    );
                                  }}
                                />
                                <span>
                                  Exonerar <strong>{g.name}</strong> ({g.email})
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {!isRental && (
                <div>
                  <label htmlFor="amend-end-date" className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-foreground">
                    Nova data de término <span className="font-normal text-muted-foreground normal-case">(opcional — renovação)</span>
                  </label>
                  <input
                    id="amend-end-date"
                    type="date"
                    value={newEndDate}
                    onChange={(event) => setNewEndDate(event.target.value)}
                    className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary-500 sm:max-w-xs"
                  />
                </div>
              )}
            </section>
          )}

          {!source && (
            <div className="grid gap-3">
              <button
                type="button"
                onClick={() => setSource("upload")}
                className="flex items-center gap-3 rounded-xl border border-border bg-card p-4 text-left transition-colors hover:border-primary-300 hover:bg-muted"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-50">
                  <Upload className="h-4 w-4 text-primary-600" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-foreground">Carregar documento</span>
                  <span className="block text-xs leading-relaxed text-muted-foreground">
                    Envie o aditivo já pronto em .docx.
                  </span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSource("template");
                  if (templates.length === 0) void loadTemplates();
                }}
                className="flex items-center gap-3 rounded-xl border border-border bg-card p-4 text-left transition-colors hover:border-primary-300 hover:bg-muted"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-50">
                  <Pencil className="h-4 w-4 text-primary-600" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-foreground">Criar a partir de modelo</span>
                  <span className="block text-xs leading-relaxed text-muted-foreground">
                    Escolha um modelo, preencha as variáveis e edite o documento.
                  </span>
                </span>
              </button>
              {!editing && Boolean(contract.content) && (
                <button
                  type="button"
                  onClick={() => setSource("current")}
                  className="flex items-center gap-3 rounded-xl border border-border bg-card p-4 text-left transition-colors hover:border-primary-300 hover:bg-muted"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-50">
                    <FileText className="h-4 w-4 text-primary-600" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-foreground">Usar minuta atual do contrato</span>
                    <span className="block text-xs leading-relaxed text-muted-foreground">
                      Mantém o texto vigente aplicando os novos termos de prazo, valor ou reajuste acima.
                    </span>
                  </span>
                </button>
              )}
            </div>
          )}

          {source === "current" && !editing && (
            <div className="flex items-center justify-between rounded-xl border border-border bg-card px-4 py-3 text-sm">
              <div className="flex items-center gap-2.5 min-w-0">
                <FileText className="h-4 w-4 shrink-0 text-primary-600" />
                <span className="truncate font-medium text-foreground">Usando a minuta vigente como base do aditivo</span>
              </div>
              <button
                type="button"
                onClick={() => setSource(null)}
                className="shrink-0 text-xs font-medium text-primary-600 hover:underline"
              >
                Trocar forma
              </button>
            </div>
          )}

          {source === "upload" && !editing && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">Documento do aditivo *</h3>
                <button
                  type="button"
                  onClick={() => {
                    setSource(null);
                    setUploadName(null);
                    setUploadBase64(null);
                    setEditorFile(null);
                  }}
                  className="text-xs font-medium text-primary-600 hover:underline"
                >
                  Trocar forma
                </button>
              </div>
              <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-muted p-10 text-center transition-colors hover:border-primary-300 hover:bg-card">
                <Upload className="h-6 w-6 text-muted-foreground" />
                <span className="text-sm font-medium text-foreground">
                  {uploadName ?? "Clique para escolher um arquivo .docx"}
                </span>
                <span className="text-xs text-muted-foreground">Até 10 MB</span>
                <input
                  type="file"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void handleFile(file);
                  }}
                />
              </label>
              {uploadName && (
                <p className="flex items-center gap-2 text-xs font-medium text-status-ok">
                  <FileText className="h-3.5 w-3.5" />
                  {uploadName} pronto para envio
                </p>
              )}
            </section>
          )}

          {source === "template" && (
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">Modelo *</h3>
                <button
                  type="button"
                  onClick={() => {
                    setSource(null);
                    setEditorFile(null);
                    setSelectedTemplate(null);
                    setVariableKeys([]);
                    setAppliedVariables(false);
                    setVariableFormOpen(false);
                  }}
                  className="text-xs font-medium text-primary-600 hover:underline"
                >
                  Trocar forma
                </button>
              </div>

              {loadingTemplates ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Carregando modelos…
                </p>
              ) : templates.length === 0 ? (
                <p className="rounded-xl border border-border bg-muted p-4 text-sm text-muted-foreground">
                  Nenhum modelo cadastrado. Cadastre em <strong>Modelos de Contrato</strong> ou use o carregamento de
                  documento.
                </p>
              ) : (
                <NativeSelect
                  value={selectedTemplate?.id ?? ""}
                  onChange={(event) => {
                    const template = templates.find((item) => item.id === event.target.value);
                    if (template) handlePickTemplate(template);
                  }}
                >
                  <option value="">Selecione um modelo…</option>
                  {templates.map((template) => (
                    <option key={template.id} value={template.id}>
                      {template.name}
                    </option>
                  ))}
                </NativeSelect>
              )}

              {editorFile && variableFormOpen && (
                /*
                  Sem contêiner com scroll próprio: `PreviewVariableForm` já limita
                  a altura e rola internamente. Aninhar produzia duas barras de
                  rolagem na mesma área.
                */
                <PreviewVariableForm
                  templateVariables={variableKeys}
                  autoFilledData={variableData}
                  onConfirm={handleVariableConfirm}
                  onCancel={() => setVariableFormOpen(false)}
                  // O aditivo vai para assinatura eletrônica: variável sem valor
                  // fica vazia, não com a linha de preenchimento.
                  emptyValue=""
                />
              )}

            </section>
          )}

          {editorFile && !variableFormOpen && (
            <div
              className={clsx(
                "flex flex-col overflow-hidden rounded-xl border border-border bg-card",
                isFullScreen ? "fixed inset-4 z-[60]" : "shrink-0 h-[460px]",
              )}
            >
              <div className="flex items-center justify-between gap-2 border-b border-border bg-muted px-3 py-2">
                <span className="truncate text-xs text-muted-foreground">
                  {appliedVariables
                    ? "Documento com as variáveis aplicadas — edite antes de enviar"
                    : "Edite o documento antes de enviar"}
                </span>
                <div className="flex shrink-0 items-center gap-1">
                  {variableKeys.length > 0 && (
                    <Button variant="ghost" size="sm" className="gap-1 text-xs" onClick={() => setVariableFormOpen(true)}>
                      <RefreshCw className="h-3.5 w-3.5" />
                      Variáveis
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="gap-1 text-xs"
                    onClick={() => setIsFullScreen((value) => !value)}
                  >
                    {isFullScreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                    {isFullScreen ? "Sair" : "Tela cheia"}
                  </Button>
                </div>
              </div>
              <div data-superdoc-host="amend-panel-editor" className="flex flex-1 min-h-0 overflow-hidden bg-muted">
                <div className="h-full w-full min-w-0">
                  <SuperDocEditor
                    ref={editorRef}
                    document={editorFile}
                    user={editorUser}
                    isInternal
                    hideToolbar={false}
                    contained={true}
                    measurementUnit={SUPERDOC_MEASUREMENT_UNIT}
                    ui={SUPERDOC_AMEND_UI_CONFIG}
                    uiDisplayFallbackFont={SUPERDOC_DISPLAY_FONT}
                    zoom={SUPERDOC_ZOOM_CONFIG}
                    onReady={() => {
                      const host = document.querySelector<HTMLElement>('[data-superdoc-host="amend-panel-editor"]');
                      void ensureSuperDocTheme();
                      resetSuperDocScrollToTop(host);
                      localizeSuperDocUi(host);
                    }}
                    className="h-full w-full"
                  />
                </div>
              </div>
            </div>
          )}

          <p className="rounded-lg border border-border bg-muted/60 px-3 py-2 text-caption leading-snug text-muted-foreground">
            {editing
              ? "As alterações atualizam a minuta deste instrumento para envio na aba Assinatura."
              : <>Os signatários do contrato atual são copiados para o aditivo e precisam assinar novamente. Ao ser assinado, o contrato anterior passa para <em>substituído</em> e o aditivo se torna o vigente. O acompanhamento fica na aba <strong>Assinatura</strong> do aditivo.</>}
          </p>
        </div>

        {editing && !podeEnviar && contract.status !== ContractStatus.DRAFT && (
          <p className="border-t border-border bg-muted/30 px-6 pt-3 text-caption text-muted-foreground">
            Este contrato não está em rascunho, então não é possível enviar para assinatura por aqui.
            {contract.signature_locked_at ? " O envio já foi feito — acompanhe na aba Assinatura." : ""}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border bg-muted/30 px-6 py-4">
          <Button
            variant="outline"
            onClick={() => {
              reset();
              onClose();
            }}
            disabled={submitting}
          >
            Cancelar
          </Button>
          <Button variant="outline" onClick={() => void handleSubmit()} disabled={!canSubmit}>
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSignature className="h-4 w-4" />}
            {editing ? "Salvar alterações" : "Criar aditivo"}
          </Button>
          {podeEnviar && (
            <Button onClick={() => void handleSubmit(true)} disabled={!canSubmit}>
              Salvar e revisar assinatura
            </Button>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
