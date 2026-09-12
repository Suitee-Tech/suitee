import { useCallback, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import {
  Check,
  FileSignature,
  FileText,
  Loader2,
  PenLine,
  Upload,
} from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { SuperDocEditor, type SuperDocRef } from "@superdoc-dev/react";
import "@superdoc-dev/react/style.css";

import type { Contract } from "../contracts/types";
import { contractService } from "../services/contract.service";
import { templateService, type ContractTemplate } from "../services/template.service";
import { base64ToFile, fileToBase64, stripDataUrlPrefix } from "../utils/docx";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "../ui/sheet";
import { Button } from "../ui/button";

/**
 * Painel lateral do aditivo.
 *
 * O fluxo anterior pedia apenas um texto de motivo e criava um aditivo que
 * herdava o documento do contrato original — ou seja, o aditivo não tinha
 * documento próprio, e o que ia para assinatura era o contrato antigo.
 *
 * Aqui o aditivo nasce COM documento, por um de dois caminhos:
 *  - upload de um arquivo (.docx)
 *  - novo documento criado no editor a partir de um modelo
 *
 * Em ambos o documento é enviado no próprio `amend` (o backend já aceita
 * `content` e o usa como corpo do aditivo) e segue para o fluxo de assinatura
 * da tela do contrato, onde fica o acompanhamento.
 */
interface AmendDocumentPanelProps {
  open: boolean;
  onClose: () => void;
  contract: Contract;
  onCompleted?: (amendment: Contract) => void;
}

type Source = "upload" | "template" | null;

const MAX_DOCX_BYTES = 10 * 1024 * 1024;

export function AmendDocumentPanel({ open, onClose, contract, onCompleted }: AmendDocumentPanelProps) {
  const navigate = useNavigate();
  const editorRef = useRef<SuperDocRef>(null);

  const [source, setSource] = useState<Source>(null);
  const [reason, setReason] = useState("");

  // Upload
  const [uploadName, setUploadName] = useState<string | null>(null);
  const [uploadBase64, setUploadBase64] = useState<string | null>(null);

  // Modelo
  const [templates, setTemplates] = useState<ContractTemplate[]>([]);
  const [loadingTemplates, setLoadingTemplates] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<ContractTemplate | null>(null);
  const [editorFile, setEditorFile] = useState<File | null>(null);

  const [submitting, setSubmitting] = useState(false);

  const reset = useCallback(() => {
    setSource(null);
    setReason("");
    setUploadName(null);
    setUploadBase64(null);
    setSelectedTemplate(null);
    setEditorFile(null);
  }, []);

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
    // Nome e motivo são síncronos; só o conteúdo depende da leitura. Assim uma
    // falha de leitura não deixa o motivo em branco, e a interface reflete o
    // arquivo escolhido imediatamente.
    setUploadName(file.name);
    const base64 = await fileToBase64(file);
    setUploadBase64(stripDataUrlPrefix(base64));
  };

  const handlePickTemplate = (template: ContractTemplate) => {
    setSelectedTemplate(template);
    setEditorFile(base64ToFile(template.content, `${template.name}.docx`));
  };

  const contentFromEditor = async (): Promise<string | null> => {
    const instance = editorRef.current?.getInstance?.();
    if (!instance?.exportEditorsToDOCX) return null;
    const blobs = await instance.exportEditorsToDOCX();
    if (!blobs?.length) return null;
    const base64 = await fileToBase64(blobs[0]);
    return stripDataUrlPrefix(base64);
  };

  const resolvedContent = useMemo(() => {
    if (source === "upload") return uploadBase64;
    return null;
  }, [source, uploadBase64]);

  const canSubmit = Boolean(reason.trim()) && !submitting && (
    (source === "upload" && Boolean(uploadBase64)) ||
    (source === "template" && Boolean(editorFile))
  );

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      let content = resolvedContent;
      if (source === "template") {
        content = await contentFromEditor();
        if (!content) {
          // Sem exportação do editor, cai no conteúdo do modelo escolhido —
          // melhor enviar o modelo do que falhar silenciosamente.
          content = selectedTemplate ? stripDataUrlPrefix(selectedTemplate.content) : null;
        }
      }
      if (!content) {
        toast.error("Não foi possível obter o documento do aditivo.");
        return;
      }

      const created = await contractService.amend(contract.id, {
        reason: reason.trim(),
        content,
      });
      toast.success("Aditivo criado com o documento. Envie para assinatura na aba Assinatura.");
      onCompleted?.(created);
      reset();
      onClose();
      navigate(`/contratos/${created.id}`);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Erro ao criar aditivo.");
    } finally {
      setSubmitting(false);
    }
  };

  // Progresso reflete o que o operador fez, não o que o formulário pré-preencheu.
  const escolheuDocumento = source === "upload" ? Boolean(uploadBase64) : Boolean(selectedTemplate);

  const steps: { id: string; label: string; done: boolean }[] = [
    { id: "doc", label: "Documento", done: Boolean(escolheuDocumento) },
    { id: "reason", label: "Motivo", done: Boolean(reason.trim()) },
  ];

  return (
    <Sheet open={open} onOpenChange={(next: boolean) => { if (!next) { reset(); onClose(); } }}>
      <SheetContent side="right" expandable expandedWidth="sm:max-w-6xl" className="w-full sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <FileSignature className="h-5 w-5 text-primary-600" />
            Criar aditivo
          </SheetTitle>
          <SheetDescription>
            O aditivo é um novo contrato que herda os termos do atual e passa a valer quando assinado. Anexe o
            documento do aditivo ou crie um novo a partir de um modelo.
          </SheetDescription>
        </SheetHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-1 pb-4">
          <ol className="flex items-center gap-3 text-xs">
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
          </ol>

          {!source && (
            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setSource("upload")}
                className="flex flex-col items-start gap-2 rounded-xl border border-border bg-card p-4 text-left transition-colors hover:border-primary-300 hover:bg-muted"
              >
                <Upload className="h-5 w-5 text-primary-600" />
                <span className="text-sm font-bold text-foreground">Carregar documento</span>
                <span className="text-xs text-muted-foreground">Envie o aditivo já pronto em .docx.</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSource("template");
                  if (templates.length === 0) void loadTemplates();
                }}
                className="flex flex-col items-start gap-2 rounded-xl border border-border bg-card p-4 text-left transition-colors hover:border-primary-300 hover:bg-muted"
              >
                <PenLine className="h-5 w-5 text-primary-600" />
                <span className="text-sm font-bold text-foreground">Criar a partir de modelo</span>
                <span className="text-xs text-muted-foreground">Escolha um modelo e edite o documento aqui.</span>
              </button>
            </div>
          )}

          {source === "upload" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold uppercase tracking-wider text-foreground">Documento do aditivo *</label>
                <button type="button" onClick={() => { setSource(null); setUploadBase64(null); setUploadName(null); }} className="text-xs text-primary-600 hover:underline">
                  Trocar forma
                </button>
              </div>
              <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-muted p-8 text-center transition-colors hover:border-primary-300">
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
                <p className="flex items-center gap-2 text-xs text-status-ok">
                  <FileText className="h-3.5 w-3.5" />
                  {uploadName} pronto para envio
                </p>
              )}
            </div>
          )}

          {source === "template" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold uppercase tracking-wider text-foreground">Modelo *</label>
                <button type="button" onClick={() => { setSource(null); setEditorFile(null); setSelectedTemplate(null); }} className="text-xs text-primary-600 hover:underline">
                  Trocar forma
                </button>
              </div>

              {loadingTemplates ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Carregando modelos…
                </p>
              ) : templates.length === 0 ? (
                <p className="rounded-xl border border-border bg-muted p-4 text-sm text-muted-foreground">
                  Nenhum modelo cadastrado. Cadastre em <strong>Modelos de Contrato</strong> ou use o carregamento de documento.
                </p>
              ) : (
                <select
                  value={selectedTemplate?.id ?? ""}
                  onChange={(event) => {
                    const template = templates.find((item) => item.id === event.target.value);
                    if (template) handlePickTemplate(template);
                  }}
                  className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm"
                >
                  <option value="">Selecione um modelo…</option>
                  {templates.map((template) => (
                    <option key={template.id} value={template.id}>{template.name}</option>
                  ))}
                </select>
              )}

              {editorFile && (
                <div className="overflow-hidden rounded-xl border border-border">
                  <div className="border-b border-border bg-muted px-3 py-2 text-xs text-muted-foreground">
                    Edite o documento antes de enviar
                  </div>
                  <div className="h-[420px] overflow-auto">
                    <SuperDocEditor
                      ref={editorRef}
                      document={editorFile}
                      user={{ name: "Operador", email: "operador@suitee.com" }}
                      isInternal
                      hideToolbar={false}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-foreground">Motivo do aditivo *</label>
            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              rows={2}
              placeholder="Ex.: prorrogação de prazo por 12 meses; mudança de fiador"
              className="w-full resize-none rounded-xl border border-border bg-muted px-4 py-2.5 text-sm outline-none focus:bg-card focus:ring-2 focus:ring-primary-500"
            />
          </div>

          <p className="rounded-xl border border-border bg-muted p-3 text-xs text-muted-foreground">
            Os signatários do contrato atual são copiados para o aditivo e precisam assinar novamente. Ao ser
            assinado, o contrato original passa para <em>expirado</em> e o aditivo se torna o vigente. O
            acompanhamento fica na aba <strong>Assinatura</strong> do aditivo.
          </p>
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-border px-1 pt-4">
          <Button variant="outline" onClick={() => { reset(); onClose(); }} disabled={submitting}>
            Cancelar
          </Button>
          <Button onClick={handleSubmit} disabled={!canSubmit}>
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSignature className="h-4 w-4" />}
            Criar aditivo
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
