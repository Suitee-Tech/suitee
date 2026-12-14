import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { Plus, Edit2, Trash2, Copy, FileText, Save, X, Maximize2, Minimize2, Upload, ChevronDown, PanelLeftOpen, Search, Eye, ClipboardCheck } from "lucide-react";
import { templateService, ContractTemplate } from "../services/template.service";
import { SuperDocEditor, SuperDocRef } from "@superdoc-dev/react";
import "@superdoc-dev/react/style.css";
import { EmptyState } from "../ui/EmptyState";
import { Button } from "../ui/button";
import { PageHeader } from "../ui/page-header";
import { cn } from "../ui/utils";
import { formatISODateBR } from "../utils/format";
import { toast } from "sonner";
import { BlankDOCX, getFileObject } from "superdoc";
import { useOptionalAuthUser } from "../context/AuthUserContext";
import { useVariableDetection } from "../hooks/useVariableDetection";
import { useConfirmAction } from "../hooks/useConfirmAction";
import { useDomVariableHighlight } from "../hooks/useDomVariableHighlight";
import { useIsAtLeastMd } from "../hooks/useMediaQuery";
import { VariableSidebar } from "../components/contract-editor/VariableSidebar";
import { VariableMappingDialog } from "../components/contract-editor/VariableMappingDialog";
import {
  TextToVariablePopover,
  type TextToVariableExternalRequest,
} from "../components/contract-editor/TextToVariablePopover";
import { TemplateSimulationModal } from "../components/contract-editor/TemplateSimulationModal";
import { renderTemplateAuditSurface } from "../components/contract-editor/templateAudit";
import {
  computeDropCaretRect,
  computeFloatingSelectionPosition,
  executeVariableDropInsert,
  resolveCaretPointAtCoordinates,
  type DropCaretRect,
} from "../components/contract-editor/dropPosition";
import {
  createTemplateEditorUiConfig,
  ensureSuperDocTheme,
  localizeSuperDocUi,
  resetSuperDocScrollToTop,
  SUPERDOC_DISPLAY_FONT,
  SUPERDOC_MEASUREMENT_UNIT,
  SUPERDOC_ZOOM_CONFIG,
} from "../components/contract-editor/superdocConfig";
import { getVariableByKey, isSystemVariable } from "../contracts/contractVariables";
import { classifyContractTemplate, sortTemplatesByPriority } from "../utils/contractTemplateMeta";
import {
  base64ToFile,
  type DocxVariableMarker,
  formatDocxTemplateIssue,
  inspectDocxBlobContent,
  inspectDocxTemplate,
  replaceDocxText,
  replaceDocxVariable,
  fileToBase64,
} from "../utils/docx";

const FALLBACK_EDITOR_USER = { name: "Operador", email: "operador@suitee.com" };

const formatUpdatedAt = (value?: string): string => {
  if (!value) return "—";
  // Guard against zero/sentinel dates like "0001-01-01..." returned by the backend
  if (value.startsWith("0001-") || value.startsWith("0000-")) return "—";
  return formatISODateBR(value) || "—";
};

const copyToClipboard = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};

const VARIABLE_TOKEN_RE = /^\{\{[\s\S]+\}\}$/;

const injectVariableStyles = () => {
  if (document.getElementById("superdoc-variable-styles")) return;
  const style = document.createElement("style");
  style.id = "superdoc-variable-styles";
  style.innerHTML = `
 .variable-highlight {
 background-color: #f0fdf4 !important;
 color: #15803d !important;
 border: 1px solid #bbf7d0 !important;
 border-radius: 4px !important;
 padding: 2px 4px !important;
 font-family: monospace !important;
 font-size: 0.9em !important;
 font-weight: 600 !important;
 cursor: pointer !important;
 transition: all 0.2s !important;
 display: inline-block !important;
 line-height: 1.2 !important;
 box-shadow: 0 1px 2px rgba(0,0,0,0.05) !important;
 }
 .variable-highlight:hover {
 background-color: #dcfce7 !important;
 border-color: #86efac !important;
 box-shadow: 0 2px 4px rgba(0,0,0,0.1) !important;
 }
 .variable-highlight-unidentified {
 background-color: #fefce8 !important;
 color: #a16207 !important;
 border-color: #fde047 !important;
 }
 .variable-highlight-unidentified:hover {
 background-color: #fef9c3 !important;
 border-color: #facc15 !important;
 }
 .variable-highlight-locate {
 outline: 2px solid #2563eb !important;
 outline-offset: 2px !important;
 box-shadow: 0 0 0 4px rgba(37, 99, 235, 0.2) !important;
 }
 `;
  document.head.appendChild(style);
};

/**
 * Tela de modelos de contrato. Com `embedded` ela vira só o EDITOR, para ser
 * montada dentro de um painel de outra tela — hoje o painel de contrato da
 * esteira, que sem modelo cadastrado não tem minuta para gerar.
 *
 * Nesse modo: abre direto no cadastro de um modelo novo (ou edição do
 * `initialTemplateId` informado), o "Voltar" fecha o painel (`onExit`) em vez
 * de cair na lista de modelos, o botão de tela cheia fica oculto (ele é
 * `fixed` em z-50 e nasceria atrás do painel) e o modelo salvo é devolvido por
 * `onSaved` para a esteira já selecioná-lo.
 */
export function ContractTemplates({
  embedded = false,
  initialTemplateId,
  onExit,
  onSaved,
}: {
  embedded?: boolean;
  initialTemplateId?: string;
  onExit?: () => void;
  onSaved?: (template: ContractTemplate) => void;
} = {}) {
  const authUser = useOptionalAuthUser();
  const editorUser = useMemo(
    () => ({
      name: authUser?.fullname || [authUser?.firstname, authUser?.lastname].filter(Boolean).join(" ") || FALLBACK_EDITOR_USER.name,
      email: authUser?.email || FALLBACK_EDITOR_USER.email,
    }),
    [authUser?.email, authUser?.firstname, authUser?.fullname, authUser?.lastname],
  );
  const { confirmAction, confirmationDialog } = useConfirmAction();
  const [templates, setTemplates] = useState<ContractTemplate[]>([]);
  const [templateSearch, setTemplateSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<ContractTemplate | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [templateDesc, setTemplateDesc] = useState("");
  const [templateFile, setTemplateFile] = useState<File | null>(null);
  const [editorMountKey, setEditorMountKey] = useState(0);
  const [docxVariableKeys, setDocxVariableKeys] = useState<string[]>([]);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const isDesktop = useIsAtLeastMd();
  const [sidebarWidth, setSidebarWidth] = useState(320);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobilePanelOpen, setMobilePanelOpen] = useState(true);
  const sidebarRef = useRef<HTMLDivElement>(null);

  const [mappingDialogOpen, setMappingDialogOpen] = useState(false);
  const [mappingTarget, setMappingTarget] = useState<{
    key: string;
    mode: "map" | "remap";
    oldKey?: string;
    isSingleReplace?: boolean;
    occurrenceIndex?: number;
    marker?: DocxVariableMarker;
    sourceTag?: string;
  }>({ key: "", mode: "map" });

  const [isDraggingOverEditor, setIsDraggingOverEditor] = useState(false);
  const [dropCaret, setDropCaret] = useState<DropCaretRect | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [simulationOpen, setSimulationOpen] = useState(false);
  const [simulationBase64, setSimulationBase64] = useState<string | null>(null);
  const [textToVarRequest, setTextToVarRequest] = useState<TextToVariableExternalRequest | null>(null);
  const [selectionQuickAction, setSelectionQuickAction] = useState<{
    text: string;
    target: unknown;
    left: number;
    top: number;
  } | null>(null);
  const editorReadyRef = useRef(false);
  const handleSaveRef = useRef<() => Promise<void> | void>(() => {});
  const selectionCleanupRef = useRef<(() => void) | null>(null);
  const auditListenersRef = useRef<Set<() => void>>(new Set());
  const auditKeysRef = useRef<string[]>([]);

  useEffect(() => {
    const stored = Number(window.localStorage.getItem("contract-editor-sidebar-width"));
    if (Number.isFinite(stored) && stored >= 280 && stored <= 440) setSidebarWidth(stored);
  }, []);

  const beginSidebarResize = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = sidebarRef.current?.getBoundingClientRect().width ?? sidebarWidth;
    const onMove = (moveEvent: PointerEvent) => {
      const next = Math.min(440, Math.max(280, startWidth + moveEvent.clientX - startX));
      setSidebarWidth(next);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setSidebarWidth((current) => {
        window.localStorage.setItem("contract-editor-sidebar-width", String(current));
        return current;
      });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
  };

  useEffect(() => {
    let cancelled = false;
    if (!templateFile) {
      setDocxVariableKeys([]);
      return;
    }
    fileToBase64(templateFile)
      .then((base64) => {
        if (cancelled) return;
        const inspection = inspectDocxTemplate(base64);
        setDocxVariableKeys(inspection.valid ? inspection.variables : []);
      })
      .catch(() => {
        if (!cancelled) setDocxVariableKeys([]);
      });
    return () => {
      cancelled = true;
    };
  }, [templateFile]);

  const editorRef = useRef<SuperDocRef>(null);
  const editorCanvasRef = useRef<HTMLDivElement>(null);
  const detection = useVariableDetection(editorRef, {
    getDomText: () => editorCanvasRef.current?.textContent || "",
  });

  // O scan do SuperDoc cobre o corpo visível. O DOCX é a fonte de verdade e
  // também inclui cabeçalho/rodapé; unir os dois evita "Nenhuma variável
  // detectada" quando a tag existe apenas no header ou ainda não foi renderizada.
  const mergedDetection = useMemo(() => {
    const keys = Array.from(new Set([...(detection.allFoundKeys ?? []), ...docxVariableKeys]));
    const identifiedVars = keys
      .map((key) => getVariableByKey(key))
      .filter((variable): variable is NonNullable<typeof variable> => Boolean(variable));
    const unidentifiedKeys = keys.filter((key) => !getVariableByKey(key));
    return { ...detection, allFoundKeys: keys, identifiedVars, unidentifiedKeys };
  }, [detection, docxVariableKeys]);

  useEffect(() => {
    auditKeysRef.current = mergedDetection.allFoundKeys;
    auditListenersRef.current.forEach((listener) => listener());
  }, [mergedDetection.allFoundKeys]);

  useEffect(() => () => selectionCleanupRef.current?.(), []);

  // Highlight DOM de variáveis e click delegation (v2 native fallback)
  useDomVariableHighlight(editorCanvasRef, !!templateFile);

  useEffect(() => {
    const canvas = editorCanvasRef.current;
    if (!canvas) return;

    let dragCounter = 0;
    let caretRafId = 0;
    let pendingPoint: { x: number; y: number } | null = null;

    const getEditorSurface = (): Element =>
      canvas.querySelector(".superdoc-editor-container") ?? canvas;

    const clearDragVisuals = () => {
      if (caretRafId) {
        cancelAnimationFrame(caretRafId);
        caretRafId = 0;
      }
      pendingPoint = null;
      dragCounter = 0;
      setIsDraggingOverEditor(false);
      setDropCaret(null);
    };

    const scheduleCaretPreview = (clientX: number, clientY: number) => {
      pendingPoint = { x: clientX, y: clientY };
      if (caretRafId) return;
      caretRafId = requestAnimationFrame(() => {
        caretRafId = 0;
        if (!pendingPoint) return;
        const editorSurface = getEditorSurface();
        const resolved = resolveCaretPointAtCoordinates(
          document,
          editorSurface,
          pendingPoint.x,
          pendingPoint.y,
        );
        if (!resolved) {
          setDropCaret(null);
          return;
        }
        setDropCaret(computeDropCaretRect(resolved, canvas, editorSurface));
      });
    };

    const onDragOver = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("text/plain")) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      scheduleCaretPreview(e.clientX, e.clientY);
    };

    const onDragEnter = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("text/plain")) return;
      dragCounter++;
      if (dragCounter === 1) setIsDraggingOverEditor(true);
    };

    const onDragLeave = () => {
      dragCounter--;
      if (dragCounter <= 0) {
        clearDragVisuals();
      }
    };

    const onDropVariable = async (e: DragEvent) => {
      const rawText = e.dataTransfer?.getData("text/plain") ?? "";
      const text = rawText.trim();
      if (!text || !VARIABLE_TOKEN_RE.test(text)) {
        clearDragVisuals();
        return;
      }

      e.preventDefault();
      e.stopPropagation();

      const editorSurface = getEditorSurface();
      const dropPoint = resolveCaretPointAtCoordinates(
        document,
        editorSurface,
        e.clientX,
        e.clientY,
      );
      clearDragVisuals();

      try {
        const superdoc = editorRef.current?.getInstance();
        const editor = superdoc?.activeEditor;
        const inserted = await executeVariableDropInsert(
          editor as any,
          text,
          dropPoint,
          editorSurface,
        );
        if (inserted) {
          setHasUnsavedChanges(true);
          setTimeout(() => detection.triggerScan(), 400);
          toast.success(`Variável ${text} inserida no documento`);
          return;
        }
      } catch (err) {
        console.error("Erro ao inserir via Document API", err);
      }

      const copied = await copyToClipboard(text);
      if (copied) {
        toast.info(`Variável ${text} copiada — cole no documento com Ctrl+V`);
      } else {
        toast.error("Não foi possível inserir a variável automaticamente.");
      }
    };

    const onDragEnd = () => {
      clearDragVisuals();
      setTimeout(() => detection.triggerScan(), 800);
    };

    canvas.addEventListener("dragover", onDragOver, true);
    canvas.addEventListener("dragenter", onDragEnter, true);
    canvas.addEventListener("dragleave", onDragLeave, true);
    canvas.addEventListener("drop", onDropVariable, true);
    window.addEventListener("dragend", onDragEnd, false);

    return () => {
      clearDragVisuals();
      canvas.removeEventListener("dragover", onDragOver, true);
      canvas.removeEventListener("dragenter", onDragEnter, true);
      canvas.removeEventListener("dragleave", onDragLeave, true);
      canvas.removeEventListener("drop", onDropVariable, true);
      window.removeEventListener("dragend", onDragEnd, false);
    };
  }, [detection, templateFile]);

  useEffect(() => {
    loadTemplates();
  }, []);

  useEffect(() => {
    const handleVariableClicked = (e: Event) => {
      const customEvent = e as CustomEvent<{
        key: string;
        marker?: DocxVariableMarker;
        pos: number;
        sourceTag?: string;
      }>;
      const { key, marker, sourceTag } = customEvent.detail;

      const isIdentified = detection.identifiedVars.some((v) => v.key === key);
      setMappingTarget({
        key,
        mode: isIdentified ? "remap" : "map",
        // Uma tag de lista não pode ser alterada isoladamente sem quebrar seu
        // par de abertura/fechamento; nesse caso remapeamos a variável inteira.
        isSingleReplace: !marker,
        occurrenceIndex: customEvent.detail.pos,
        marker,
        sourceTag,
      });
      setMappingDialogOpen(true);
    };

    window.addEventListener("variable-clicked", handleVariableClicked);
    return () => window.removeEventListener("variable-clicked", handleVariableClicked);
  }, [detection]);

  const loadTemplates = async () => {
    try {
      setLoading(true);
      const data = await templateService.list();
      setTemplates(data || []);
    } catch (error) {
      console.error("Failed to load templates", error);
      toast.error("Erro ao carregar templates");
    } finally {
      setLoading(false);
    }
  };

  const loadBlankDocx = async () => {
    try {
      const file = await getFileObject(
        BlankDOCX,
        "blank.docx",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      );
      return file;
    } catch (e) {
      console.error("Failed to load blank docx", e);
      return new File([], "blank.docx");
    }
  };

  const resetSelectionOverlays = useCallback(() => {
    setTextToVarRequest(null);
    setSelectionQuickAction(null);
  }, []);

  const handleCreateNew = async () => {
    resetSelectionOverlays();
    setIsCreating(true);
    setEditingTemplate(null);
    setTemplateName("");
    setTemplateDesc("");
    setHasUnsavedChanges(false);
    editorReadyRef.current = false;
    const file = await loadBlankDocx();
    setTemplateFile(file);
    setEditorMountKey((k) => k + 1);
  };

  // Quem chega pelo painel de contrato da esteira já chega para criar ou editar
  // o modelo selecionado sem sair da negociação aberta.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!embedded || autoStarted.current) return;
    if (initialTemplateId) {
      if (loading) return;
      const target = templates.find((tpl) => tpl.id === initialTemplateId);
      if (target) {
        autoStarted.current = true;
        handleEdit(target);
        return;
      }
      autoStarted.current = true;
      void templateService
        .getById(initialTemplateId)
        .then((tpl) => {
          if (tpl) handleEdit(tpl);
          else void handleCreateNew();
        })
        .catch(() => void handleCreateNew());
      return;
    }
    autoStarted.current = true;
    void handleCreateNew();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dispara uma única vez, na abertura do painel
  }, [embedded, initialTemplateId, loading, templates]);

  const handleEdit = (tpl: ContractTemplate) => {
    resetSelectionOverlays();
    setIsCreating(false);
    setEditingTemplate(tpl);
    setTemplateName(tpl.name);
    setTemplateDesc(tpl.description || "");
    setHasUnsavedChanges(false);
    editorReadyRef.current = false;
    const file = base64ToFile(tpl.content, `${tpl.name}.docx`);
    setTemplateFile(file);
    setEditorMountKey((k) => k + 1);
  };

  const handleImportDocx = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (
      !file.name.endsWith(".docx") &&
      file.type !== "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    ) {
      toast.error("Por favor, selecione um arquivo .docx válido");
      return;
    }

    resetSelectionOverlays();
    editorReadyRef.current = false;
    setTemplateFile(file);
    setHasUnsavedChanges(true);
    setEditorMountKey((k) => k + 1);
    toast.success("Documento importado com sucesso!");
    e.target.value = "";
  };

  const handleDelete = (id: string) => {
    confirmAction(
      "Tem certeza que deseja excluir este modelo? Esta ação não pode ser desfeita.",
      async () => {
        try {
          await templateService.delete(id);
          toast.success("Modelo excluído com sucesso");
          loadTemplates();
        } catch (e) {
          console.error(e);
          toast.error("Erro ao excluir modelo");
          throw e;
        }
      },
      { title: "Excluir modelo", confirmLabel: "Excluir", variant: "danger" },
    );
  };

  const handleDuplicate = async (tpl: ContractTemplate) => {
    try {
      await templateService.create({
        name: `${tpl.name} (Cópia)`,
        description: tpl.description,
        content: tpl.content,
        variables: tpl.variables,
      });
      toast.success("Modelo duplicado");
      loadTemplates();
    } catch (e) {
      toast.error("Erro ao duplicar modelo");
    }
  };

  const locateCursorRef = useRef<Record<string, number>>({});

  const applyUpdatedDocxFile = useCallback(async (nextFile: File) => {
    const scrollTop = editorCanvasRef.current?.scrollTop ?? 0;
    const superdoc = editorRef.current?.getInstance();
    let replacedInPlace = false;
    if (superdoc?.replaceDocument) {
      try {
        const result = await superdoc.replaceDocument(nextFile);
        replacedInPlace = result?.ok !== false;
      } catch {
        replacedInPlace = false;
      }
    }
    setTemplateFile(nextFile);
    if (!replacedInPlace) {
      setEditorMountKey((k) => k + 1);
    }
    window.requestAnimationFrame(() => {
      if (editorCanvasRef.current) editorCanvasRef.current.scrollTop = scrollTop;
    });
  }, []);

  const handleCopyVariable = useCallback(async (key: string) => {
    const token = `{{${key}}}`;
    const copied = await copyToClipboard(token);
    if (copied) toast.success(`Copiado: ${token}. Cole no documento.`);
    else toast.error("Não foi possível copiar para a área de transferência.");
  }, []);

  const handleInsertVariable = useCallback(
    async (key: string) => {
      const token = `{{${key}}}`;
      const superdoc = editorRef.current?.getInstance() as any;
      const editor = superdoc?.activeEditor as any;

      try {
        if (editor?.doc) {
          let selectionTarget: unknown = null;
          if (editor.doc.selection?.current) {
            const sel = await editor.doc.selection.current({ includeText: false });
            selectionTarget = (sel as any)?.selectionTarget ?? (sel as any)?.target ?? null;
          }
          if (!selectionTarget && superdoc?.ui?.selection?.capture) {
            const snap = superdoc.ui.selection.capture();
            selectionTarget = snap?.selectionTarget ?? snap?.target ?? null;
          }
          if (!selectionTarget && (typeof editor.focus === "function" || typeof editor.authoring?.focusEditable === "function")) {
            try {
              editor.authoring?.focusEditable?.() ?? editor.focus?.();
              if (editor.doc.selection?.current) {
                const retrySel = await editor.doc.selection.current({ includeText: false });
                selectionTarget = (retrySel as any)?.selectionTarget ?? (retrySel as any)?.target ?? null;
              }
            } catch {
              // fallback segue para área de transferência
            }
          }
          if (selectionTarget) {
            let receipt: any;
            if (editor.doc.insert) {
              receipt = await editor.doc.insert({
                target: selectionTarget as any,
                value: token,
                type: "text",
              } as any);
            } else if (editor.doc.replace) {
              receipt = await editor.doc.replace({
                target: selectionTarget as any,
                text: token,
              });
            }
            const failed = receipt?.success === false || receipt?.ok === false;
            if (receipt && !failed) {
              setHasUnsavedChanges(true);
              void copyToClipboard(token);
              toast.success(`Inserido no documento: ${token}`);
              setTimeout(() => detection.triggerScan(), 350);
              if (typeof window !== "undefined" && window.matchMedia?.("(max-width: 767px)").matches) {
                setMobilePanelOpen(false);
              }
              return;
            }
          }
        }
        // Fallback direto no ProseMirror/Tiptap quando SuperDoc.doc.insert não captura seleção.
        const pmInserted =
          editor?.commands?.insertContent?.(token) ??
          editor?.chain?.()?.focus?.()?.insertContent?.(token)?.run?.();
        if (pmInserted) {
          setHasUnsavedChanges(true);
          void copyToClipboard(token);
          toast.success(`Inserido no documento: ${token}`);
          setTimeout(() => detection.triggerScan(), 350);
          if (typeof window !== "undefined" && window.matchMedia?.("(max-width: 767px)").matches) {
            setMobilePanelOpen(false);
          }
          return;
        }
      } catch (err) {
        console.debug("Falha na inserção direta no cursor, usando clipboard", err);
      }

      const copied = await copyToClipboard(token);
      if (copied) {
        toast.success(`Copiado: ${token}. Clique no documento e cole (Ctrl/Cmd+V).`);
      } else {
        toast.error("Clique no ponto desejado do documento antes de inserir a variável.");
      }
      if (typeof window !== "undefined" && window.matchMedia?.("(max-width: 767px)").matches) {
        setMobilePanelOpen(false);
      }
    },
    [detection],
  );

  const handleLocateVariable = useCallback(async (key: string) => {
    const root = editorCanvasRef.current;
    if (!root) return;
    const target = `{{${key}}}`;
    const pulseElement = (element: HTMLElement | null) => {
      if (!element) return;
      element.classList.add("variable-highlight-locate");
      window.setTimeout(() => element.classList.remove("variable-highlight-locate"), 1800);
    };

    const highlighted = Array.from(root.querySelectorAll<HTMLElement>("[data-variable-key]")).filter(
      (element) => element.getAttribute("data-variable-key") === key,
    );
    if (highlighted.length > 0) {
      const currentIdx = locateCursorRef.current[key] ?? -1;
      const nextIdx = (currentIdx + 1) % highlighted.length;
      locateCursorRef.current[key] = nextIdx;
      const element = highlighted[nextIdx];
      element.scrollIntoView({ behavior: "smooth", block: "center" });
      pulseElement(element);
      toast.info(
        highlighted.length > 1
          ? `Ocorrência ${nextIdx + 1} de ${highlighted.length}: ${target}`
          : `Localizada no documento: ${target}`,
      );
      return;
    }

    const superdoc = editorRef.current?.getInstance();
    const editor = superdoc?.activeEditor as any;
    if (editor?.doc?.query?.match && editor?.authoring?.setSelectionTarget) {
      try {
        const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const matched = await editor.doc.query.match({
          select: { type: "text", pattern: escaped },
        });
        const items = Array.isArray(matched?.items) ? matched.items : [];
        if (items.length > 0) {
          const currentIdx = locateCursorRef.current[key] ?? -1;
          const nextIdx = (currentIdx + 1) % items.length;
          locateCursorRef.current[key] = nextIdx;
          const hitTarget = items[nextIdx]?.target;
          if (hitTarget) {
            await editor.authoring.setSelectionTarget({ target: hitTarget, focus: true });
            toast.info(
              items.length > 1
                ? `Ocorrência ${nextIdx + 1} de ${items.length}: ${target}`
                : `Localizada no documento: ${target}`,
            );
            return;
          }
        }
      } catch {
        // segue para fallback DOM / search
      }
    }

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const textMatches: Array<{ node: Node; offset: number }> = [];
    let node: Node | null = walker.nextNode();
    while (node) {
      const text = node.nodeValue || "";
      let idx = text.indexOf(target);
      while (idx >= 0) {
        textMatches.push({ node, offset: idx });
        idx = text.indexOf(target, idx + target.length);
      }
      node = walker.nextNode();
    }
    if (textMatches.length > 0) {
      const currentIdx = locateCursorRef.current[key] ?? -1;
      const nextIdx = (currentIdx + 1) % textMatches.length;
      locateCursorRef.current[key] = nextIdx;
      const hit = textMatches[nextIdx];
      const range = document.createRange();
      range.setStart(hit.node, hit.offset);
      range.setEnd(hit.node, hit.offset + target.length);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      const element = hit.node.parentElement;
      element?.scrollIntoView({ behavior: "smooth", block: "center" });
      pulseElement(element);
      toast.info(
        textMatches.length > 1
          ? `Ocorrência ${nextIdx + 1} de ${textMatches.length}: ${target}`
          : `Localizada no documento: ${target}`,
      );
      return;
    }

    const snapshot = superdoc?.ui?.search?.find?.(target);
    if (snapshot && snapshot.total > 0) {
      superdoc?.ui?.search?.next?.();
      return;
    }
    toast.info(`Variável ${target} não encontrada na área visível do documento.`);
  }, []);

  const handleMapVariable = useCallback((key: string) => {
    setMappingTarget({ key, mode: "map" });
    setMappingDialogOpen(true);
  }, []);

  const handleRemapVariable = useCallback((key: string) => {
    setMappingTarget({ key, mode: "remap" });
    setMappingDialogOpen(true);
  }, []);

  const handleReplaceVariable = useCallback(
    async (
      oldKey: string,
      newKey: string,
      isSingleReplace?: boolean,
      occurrenceIndex?: number,
      marker?: DocxVariableMarker,
      sourceTag?: string,
    ) => {
      if (oldKey === newKey) return;

      const superdoc = editorRef.current?.getInstance();
      if (!superdoc) return;

      try {
        const blobs = await superdoc.exportEditorsToDOCX();
        if (!blobs || blobs.length === 0) return;

        const arrayBuffer = await blobs[0].arrayBuffer();
        const result = replaceDocxVariable(
          arrayBuffer,
          oldKey,
          newKey,
          {
            replaceAll: !isSingleReplace,
            occurrenceIndex,
            marker,
            sourceTag,
          },
        );
        if (result.replacements === 0) {
          toast.error(`A variável {{${oldKey}}} não foi encontrada no DOCX exportado`);
          return;
        }

        // Quando possível no corpo sem marcador de loop, substitui in-place via Document API
        // para preservar Undo/Redo, zoom e rolagem sem recarregar o worker.
        const editor = superdoc.activeEditor as any;
        const oldTag = sourceTag || `{{${oldKey}}}`;
        const newTag = `{{${newKey}}}`;
        if (!marker && editor?.doc?.query?.match && editor?.doc?.replace) {
          try {
            const escaped = oldTag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            const queryResult = await editor.doc.query.match({
              select: { type: "text", pattern: escaped },
            });
            const items = Array.isArray(queryResult?.items) ? queryResult.items : [];
            const expectedCount = replaceDocxVariable(arrayBuffer, oldKey, newKey, {
              replaceAll: true,
              marker,
              sourceTag,
            }).replacements;

            if (items.length === expectedCount && items.length > 0) {
              const targetIndexes = isSingleReplace
                ? [Math.min(Math.max(0, occurrenceIndex ?? 0), items.length - 1)]
                : items.map((_: unknown, idx: number) => idx).reverse();

              let replacedInPlace = 0;
              for (const idx of targetIndexes) {
                const itemTarget = items[idx]?.target;
                if (!itemTarget) continue;
                const receipt = await editor.doc.replace({ target: itemTarget, text: newTag });
                if (receipt && receipt.success !== false && receipt.ok !== false) {
                  replacedInPlace++;
                }
              }

              if (replacedInPlace === targetIndexes.length) {
                setHasUnsavedChanges(true);
                toast.success(`${replacedInPlace} ocorrência(s) de {{${oldKey}}} substituída(s) por {{${newKey}}}`);
                setTimeout(() => detection.triggerScan(), 400);
                return;
              }
            }
          } catch {
            // Segue para aplicação via OOXML quando o body não cobrir todas as ocorrências (ex.: cabeçalho/rodapé).
          }
        }

        const newFile = new File([result.content], templateFile?.name || "template.docx", {
          type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        });

        await applyUpdatedDocxFile(newFile);
        setHasUnsavedChanges(true);
        toast.success(
          `${result.replacements} ocorrência(s) de {{${oldKey}}} substituída(s) por {{${newKey}}}`,
        );

        setTimeout(() => detection.triggerScan(), 400);
      } catch (e) {
        console.error("Error replacing variable", e);
        toast.error("Erro ao substituir variável no documento");
      }
    },
    [templateFile, detection, applyUpdatedDocxFile],
  );

  const handleCreateVariableFromText = useCallback(
    async (selectedText: string, variableKey: string, selectionTarget?: unknown) => {
      const superdoc = editorRef.current?.getInstance();
      if (!superdoc) return false;

      try {
        const editor = superdoc.activeEditor;
        if (selectionTarget && editor?.doc?.replace) {
          const receipt = await editor.doc.replace({
            target: selectionTarget as any,
            text: `{{${variableKey}}}`,
          });
          const failed = (receipt as any)?.success === false || (receipt as any)?.ok === false;
          if (!failed) {
            setHasUnsavedChanges(true);
            setTimeout(() => detection.triggerScan(), 500);
            return true;
          }
        }

        const blobs = await superdoc.exportEditorsToDOCX();
        if (!blobs || blobs.length === 0) return false;

        const arrayBuffer = await blobs[0].arrayBuffer();
        const matchCount = replaceDocxText(
          arrayBuffer,
          selectedText,
          selectedText,
        ).replacements;
        if (matchCount !== 1) {
          await navigator.clipboard.writeText(`{{${variableKey}}}`);
          toast.info(
            matchCount > 1
              ? `O texto aparece ${matchCount} vezes. A variável foi copiada para evitar substituir o trecho errado.`
              : `Variável {{${variableKey}}} copiada. Substitua o texto selecionado manualmente.`,
          );
          return false;
        }

        const result = replaceDocxText(
          arrayBuffer,
          selectedText,
          `{{${variableKey}}}`,
          false,
        );

        if (result.replacements === 0) {
          await navigator.clipboard.writeText(`{{${variableKey}}}`);
          toast.info(
            `Variável {{${variableKey}}} copiada. Substitua o texto selecionado manualmente.`,
          );
          return false;
        }

        const newFile = new File([result.content], templateFile?.name || "template.docx", {
          type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        });

        await applyUpdatedDocxFile(newFile);
        setHasUnsavedChanges(true);
        setTimeout(() => detection.triggerScan(), 400);
        return true;
      } catch (e) {
        console.error("Error creating variable from text", e);
        await copyToClipboard(`{{${variableKey}}}`);
        toast.info(`Variável {{${variableKey}}} copiada. Substitua o texto manualmente.`);
        return false;
      }
    },
    [templateFile, detection, applyUpdatedDocxFile],
  );

  const persistTemplate = async (base64Content: string, exportedVariables: string[]) => {
    try {
      let saved: ContractTemplate | null = null;

      // Embutido, quem avisa é a esteira (o aviso dela diz que o modelo já
      // entrou selecionado): dois toasts seguidos só fazem ruído.
      if (isCreating) {
        saved = await templateService.create({
          name: templateName,
          description: templateDesc,
          content: base64Content,
          variables: exportedVariables,
        });
        if (!embedded) toast.success("Modelo criado com sucesso");
      } else if (editingTemplate) {
        saved = await templateService.update(editingTemplate.id, {
          name: templateName,
          description: templateDesc,
          content: base64Content,
          variables: exportedVariables,
        });
        if (!embedded) toast.success("Modelo atualizado com sucesso");
      }

      // Embutido, quem fecha o painel e recarrega a lista é a esteira — o
      // modelo salvo volta por `onSaved` para já entrar selecionado.
      setHasUnsavedChanges(false);
      if (embedded) {
        if (saved) onSaved?.(saved);
        return;
      }

      setIsCreating(false);
      setEditingTemplate(null);
      setTemplateFile(null);
      loadTemplates();
    } catch (e) {
      console.error(e);
      toast.error("Erro ao salvar modelo");
      // Mantém a confirmação aberta para permitir nova tentativa.
      throw e;
    }
  };

  const handleSaveTemplate = async () => {
    if (savingTemplate) return;
    if (!templateName.trim()) {
      toast.error("Nome do modelo é obrigatório");
      return;
    }

    setSavingTemplate(true);
    try {
      const superdoc = editorRef.current?.getInstance();
      if (!superdoc) {
        toast.error("Editor não inicializado");
        return;
      }

      const blobs = await superdoc.exportEditorsToDOCX();
      if (!blobs || blobs.length === 0) {
        toast.error("Erro ao gerar arquivo do modelo");
        return;
      }

      const docxBlob = blobs[0];
      const base64Content = await fileToBase64(docxBlob);
      const inspection = inspectDocxTemplate(base64Content);

      if (!inspection.valid) {
        const details = inspection.issues
          .slice(0, 3)
          .map(formatDocxTemplateIssue)
          .join("; ");
        toast.error(`Corrija a formatação do modelo antes de salvar: ${details}`, {
          duration: 9000,
        });
        return;
      }

      const bodySummary = await inspectDocxBlobContent(docxBlob);
      if (bodySummary.validArchive && !bodySummary.hasContent) {
        confirmAction(
          "Este modelo está com o documento em branco (nenhum texto, tabela ou imagem encontrado). Deseja salvar mesmo assim?",
          () => persistTemplate(base64Content, inspection.variables),
          { title: "Salvar modelo em branco", confirmLabel: "Salvar mesmo assim", variant: "warning" },
        );
        return;
      }

      // A fonte de verdade é o DOCX exportado. A detecção visual pode ficar
      // defasada ou perder tags cujas chaves estejam divididas entre runs.
      const exportedVariables = inspection.variables;
      const unidentifiedKeys = exportedVariables.filter((key) => {
        if (isSystemVariable(key)) return false;
        const root = key.split(".")[0];
        return !isSystemVariable(root);
      });

      if (unidentifiedKeys.length > 0) {
        confirmAction(
          `Existem ${unidentifiedKeys.length} variáveis não identificadas no modelo (${unidentifiedKeys.join(
            ", ",
          )}). Deseja salvar mesmo assim?`,
          () => persistTemplate(base64Content, exportedVariables),
          { title: "Salvar modelo", confirmLabel: "Salvar mesmo assim", variant: "warning" },
        );
        return;
      }

      await persistTemplate(base64Content, exportedVariables).catch(() => {});
    } catch (e) {
      console.error(e);
      toast.error("Erro ao salvar modelo");
    } finally {
      setSavingTemplate(false);
    }
  };

  handleSaveRef.current = handleSaveTemplate;

  const closeEditorView = useCallback(() => {
    resetSelectionOverlays();
    setHasUnsavedChanges(false);
    if (embedded) {
      onExit?.();
      return;
    }
    setIsCreating(false);
    setEditingTemplate(null);
    setTemplateFile(null);
    setIsFullScreen(false);
  }, [embedded, onExit, resetSelectionOverlays]);

  const handleRequestExit = useCallback(() => {
    if (!hasUnsavedChanges) {
      closeEditorView();
      return;
    }
    confirmAction(
      "Existem alterações não salvas neste modelo. Deseja descartá-las e sair?",
      () => closeEditorView(),
      { title: "Alterações não salvas", confirmLabel: "Descartar e sair", variant: "warning" },
    );
  }, [hasUnsavedChanges, closeEditorView, confirmAction]);

  const handleOpenSimulation = useCallback(async () => {
    try {
      const superdoc = editorRef.current?.getInstance();
      let base64: string | null = null;
      if (superdoc?.exportEditorsToDOCX) {
        const blobs = await superdoc.exportEditorsToDOCX();
        if (blobs && blobs.length > 0) {
          base64 = await fileToBase64(blobs[0]);
        }
      }
      if (!base64 && templateFile) {
        base64 = await fileToBase64(templateFile);
      }
      if (!base64) {
        toast.error("Carregue ou aguarde o documento inicializar antes de simular.");
        return;
      }
      setSimulationBase64(base64);
      setSimulationOpen(true);
    } catch {
      toast.error("Não foi possível preparar a simulação do modelo.");
    }
  }, [templateFile]);

  const convertSelectionTriggerRef = useRef<
    (selectedText: string, payload?: unknown) => Promise<void>
  >(async () => {});

  convertSelectionTriggerRef.current = async (selectedText, payload) => {
    let selectionTarget: unknown;
    try {
      const superdoc = editorRef.current?.getInstance();
      const editor = superdoc?.activeEditor as any;
      if (editor?.doc?.selection?.current) {
        const sel = await editor.doc.selection.current({ includeText: true });
        selectionTarget = sel?.selectionTarget ?? sel?.target;
      }
      if (!selectionTarget && superdoc?.ui?.selection?.capture) {
        const captured = superdoc.ui.selection.capture();
        selectionTarget = captured?.selectionTarget ?? captured?.target;
      }
      if (!selectionTarget && (payload as any)?.context?.selectionTarget) {
        selectionTarget = (payload as any).context.selectionTarget;
      }
    } catch {
      // fallback continua usando o texto selecionado
    }
    setTextToVarRequest({
      text: selectedText,
      target: selectionTarget,
      nonce: Date.now(),
    });
  };

  const templateUiConfig = useMemo(
    () =>
      createTemplateEditorUiConfig((text, payload) => {
        void convertSelectionTriggerRef.current(text, payload);
      }),
    [],
  );

  useEffect(() => {
    if (!isCreating && !editingTemplate) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (!savingTemplate) {
          void handleSaveRef.current();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isCreating, editingTemplate, savingTemplate]);

  const handleOpenAuditSurface = useCallback(() => {
    const superdoc = editorRef.current?.getInstance() as any;
    if (typeof superdoc?.openSurface !== "function") {
      toast.info("Checklist de cláusulas disponível com o editor carregado.");
      return;
    }
    superdoc.openSurface({
      id: "template-clause-audit",
      mode: "floating",
      title: "Checklist de Cláusulas",
      floating: {
        placement: "bottom-right",
        width: 340,
        maxHeight: 440,
        closeOnOutsidePointerDown: false,
      },
      render: ({ container }: { container: HTMLElement }) =>
        renderTemplateAuditSurface(container, {
          getFoundKeys: () => auditKeysRef.current,
          subscribe: (listener) => {
            auditListenersRef.current.add(listener);
            return () => auditListenersRef.current.delete(listener);
          },
          onInsertVariable: (key) => {
            void handleInsertVariable(key);
          },
          onLocateVariable: (key) => {
            void handleLocateVariable(key);
          },
        }),
    });
  }, [handleInsertVariable, handleLocateVariable]);

  const attachSuperDocObservers = useCallback((superdoc: any) => {
    selectionCleanupRef.current?.();
    selectionCleanupRef.current = null;
    if (!superdoc?.ui) return;

    let lastCapture: any = null;

    const updateQuickActionPosition = () => {
      const canvas = editorCanvasRef.current;
      const target = lastCapture?.selectionTarget ?? lastCapture?.target;
      const text = lastCapture?.quotedText?.trim() ?? "";
      if (!canvas || !target || !text || /^\{\{[^}]+\}\}$/.test(text)) {
        setSelectionQuickAction(null);
        return;
      }

      const geometry = superdoc.ui.viewport?.getRect?.({ target, relativeTo: canvas });
      const rects = geometry?.rects ?? (geometry?.rect ? [geometry.rect] : []);
      if (!rects.length) {
        setSelectionQuickAction(null);
        return;
      }

      const toolbarEl = canvas.querySelector<HTMLElement>(".superdoc-toolbar-container");
      const toolbarHeight = toolbarEl?.offsetHeight ?? 44;
      const pos = computeFloatingSelectionPosition(rects, {
        width: canvas.clientWidth,
        minTop: toolbarHeight + 4,
        maxBottom: canvas.clientHeight,
      });
      if (!pos) {
        setSelectionQuickAction(null);
        return;
      }

      setSelectionQuickAction({ text, target, left: pos.left, top: pos.top });
    };

    const stopSelection = superdoc.ui.selection?.observe?.((slice: any) => {
      if (!slice || slice.status !== "ready" || slice.empty) {
        lastCapture = null;
        setSelectionQuickAction(null);
        return;
      }
      const captured = superdoc.ui.selection?.capture?.();
      if (!captured?.quotedText?.trim()) {
        lastCapture = null;
        setSelectionQuickAction(null);
        return;
      }
      lastCapture = captured;
      updateQuickActionPosition();
    });

    const stopViewport = superdoc.ui.viewport?.observe?.(() => {
      if (lastCapture) updateQuickActionPosition();
    });

    selectionCleanupRef.current = () => {
      stopSelection?.();
      stopViewport?.();
      lastCapture = null;
      setSelectionQuickAction(null);
    };
  }, []);

  if (isCreating || editingTemplate) {
    return (
      <div
        className={
          isFullScreen
            ? "fixed inset-0 z-50 bg-card flex flex-col"
            : "flex flex-col h-full bg-muted "
        }
      >
        <div className="bg-card border-b border-border shadow-sm relative z-10">
          <div className="flex flex-col md:flex-row md:items-center justify-between px-4 md:px-5 py-3 md:py-2.5 gap-3 md:gap-0">
            <div className="flex min-w-0 flex-1 items-start gap-2 md:gap-3">
              <Button
                variant="ghost"
                size="icon"
                onClick={handleRequestExit}
                className="size-8 shrink-0"
                title={embedded ? "Fechar" : "Voltar"}
                aria-label={embedded ? "Fechar cadastro do modelo" : "Voltar para a lista de modelos"}
              >
                <X className="w-4 h-4" />
              </Button>
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    placeholder="Nome do modelo..."
                    aria-label="Nome do modelo"
                    title={templateName}
                    value={templateName}
                    onChange={(e) => {
                      setTemplateName(e.target.value);
                      setHasUnsavedChanges(true);
                    }}
                    className="w-full min-w-0 rounded-sm border-none bg-transparent px-0 py-1 text-base font-semibold text-foreground placeholder:font-normal placeholder:text-muted-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-300"
                  />
                  {hasUnsavedChanges && (
                    <span className="hidden shrink-0 rounded-full border border-status-warning/30 bg-status-warning-soft px-2 py-0.5 text-xs font-medium text-status-warning sm:inline-flex">
                      Alterações não salvas
                    </span>
                  )}
                </div>
                <input
                  type="text"
                  placeholder="Descrição (opcional)"
                  aria-label="Descrição do modelo"
                  value={templateDesc}
                  onChange={(e) => {
                    setTemplateDesc(e.target.value);
                    setHasUnsavedChanges(true);
                  }}
                  className="w-full rounded-sm border-none bg-transparent px-0 py-0.5 text-xs text-muted-foreground placeholder:text-muted-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-300"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0 w-full md:w-auto justify-between md:justify-end border-t md:border-0 border-border pt-3 md:pt-0">
              <div className="flex items-center gap-2">
                <TextToVariablePopover
                  onCreateVariable={handleCreateVariableFromText}
                  editorRef={editorRef}
                  externalRequest={textToVarRequest}
                  fallbackSelection={
                    selectionQuickAction
                      ? { text: selectionQuickAction.text, target: selectionQuickAction.target }
                      : null
                  }
                  onRequestConsumed={() => setTextToVarRequest(null)}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleOpenSimulation}
                  className="text-muted-foreground hover:text-foreground"
                  title="Visualizar contrato preenchido com dados de exemplo"
                >
                  <Eye className="w-4 h-4" />
                  <span className="hidden sm:inline">Simular</span>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleOpenAuditSurface}
                  className="text-muted-foreground hover:text-foreground"
                  title="Abrir checklist flutuante de cláusulas e variáveis"
                >
                  <ClipboardCheck className="w-4 h-4" />
                  <span className="hidden sm:inline">Checklist</span>
                </Button>
                <div className="h-5 w-px bg-muted hidden sm:block" />
                <div className="flex items-center">
                  <input
                    type="file"
                    accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    className="hidden"
                    id="import-docx"
                    onChange={handleImportDocx}
                  />
                  <label
                    htmlFor="import-docx"
                    className="px-2 sm:px-3 py-1.5 text-muted-foreground hover:bg-muted rounded-lg text-xs sm:text-sm font-medium transition-colors flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-4 h-4" />{" "}
                    <span className="hidden sm:inline">Importar</span>
                  </label>
                </div>
                {/* Tela cheia é `fixed inset-0 z-50`: dentro do painel da esteira
                    (camada 200) o editor nasceria atrás do próprio painel. */}
                {!embedded && (
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setIsFullScreen(!isFullScreen)}
                    className="hidden sm:flex"
                    title={isFullScreen ? "Sair da Tela Cheia" : "Tela Cheia"}
                  >
                    {isFullScreen ? (
                      <Minimize2 className="w-4 h-4" />
                    ) : (
                      <Maximize2 className="w-4 h-4" />
                    )}
                  </Button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <div className="h-5 w-px bg-muted hidden md:block" />
                <Button
                  size="sm"
                  onClick={handleSaveTemplate}
                  loading={savingTemplate}
                  loadingText="Salvando..."
                  title="Salvar modelo (Ctrl/Cmd + S)"
                >
                  <Save className="w-4 h-4" /> Salvar
                </Button>
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-1 min-h-0 flex-col-reverse overflow-hidden md:flex-row">
          <div
            ref={sidebarRef}
            style={isDesktop ? { width: sidebarCollapsed ? 0 : sidebarWidth } : undefined}
            className={cn(
              "flex w-full shrink-0 flex-col overflow-hidden border-t border-border bg-card md:border-r md:border-t-0",
              mobilePanelOpen ? "h-[55vh]" : "h-12",
              "md:h-full",
              sidebarCollapsed && "md:border-r-0",
            )}
          >
            <button
              type="button"
              className="flex w-full shrink-0 items-center justify-between px-4 py-3 text-left md:hidden"
              aria-expanded={mobilePanelOpen}
              aria-controls="mobile-variable-panel"
              onClick={() => setMobilePanelOpen((open) => !open)}
            >
              <span className="flex items-center gap-2 text-sm font-bold text-foreground">
                Variáveis
                {(mergedDetection.allFoundKeys.length) > 0 && (
                  <span className="rounded-full bg-primary-100 px-1.5 py-0.5 text-caption font-bold text-primary-700">
                    {(mergedDetection.allFoundKeys.length)}
                  </span>
                )}
              </span>
              <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", mobilePanelOpen && "rotate-180")} />
            </button>
            <div id="mobile-variable-panel" className={cn("flex min-h-0 flex-1", !mobilePanelOpen && "hidden md:flex")}>
              <VariableSidebar
                detection={mergedDetection}
                onTriggerScan={detection.triggerScan}
                onInsertVariable={handleInsertVariable}
                onCopyVariable={handleCopyVariable}
                onMapVariable={handleMapVariable}
                onRemapVariable={handleRemapVariable}
                onLocateVariable={handleLocateVariable}
                onCollapse={() => setSidebarCollapsed(true)}
              />
            </div>
          </div>

          {!sidebarCollapsed && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Redimensionar painel de variáveis"
              onPointerDown={beginSidebarResize}
              className="hidden w-1.5 shrink-0 cursor-col-resize bg-border/60 transition-colors hover:bg-primary-300 md:block"
            />
          )}

          {templateFile && (
            <div
              ref={editorCanvasRef}
              className={cn(
                "relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-muted transition-shadow duration-150",
                isDraggingOverEditor && "ring-2 ring-inset ring-primary-400",
              )}
            >
              {sidebarCollapsed && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setSidebarCollapsed(false)}
                  className="absolute bottom-4 left-4 z-30 hidden gap-1.5 bg-card/95 shadow-sm backdrop-blur-sm md:flex"
                  aria-label="Abrir painel de variáveis"
                >
                  <PanelLeftOpen className="size-4" /> Variáveis
                </Button>
              )}
              {dropCaret && (
                <div
                  data-drop-caret="true"
                  aria-hidden="true"
                  className="pointer-events-none absolute z-40 w-0.5 rounded-full bg-primary-600 shadow-[0_0_0_2px_rgba(37,99,235,0.2)]"
                  style={{
                    left: `${dropCaret.left}px`,
                    top: `${dropCaret.top}px`,
                    height: `${dropCaret.height}px`,
                  }}
                >
                  <span className="absolute -left-[3px] -top-1 size-2 rounded-full bg-primary-600" />
                </div>
              )}
              {selectionQuickAction && (
                <div
                  className="pointer-events-auto absolute z-40 flex items-center gap-1 rounded-full border border-primary/30 bg-card/95 px-2.5 py-1 shadow-md backdrop-blur-sm"
                  style={{
                    left: `${selectionQuickAction.left}px`,
                    top: `${selectionQuickAction.top}px`,
                  }}
                >
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setTextToVarRequest({
                        text: selectionQuickAction.text,
                        target: selectionQuickAction.target,
                        nonce: Date.now(),
                      });
                      setSelectionQuickAction(null);
                    }}
                    className="h-6 rounded-full px-2 text-xs font-medium text-primary hover:bg-primary/10 hover:text-primary"
                  >
                    <Plus className="size-3.5" /> Transformar em variável
                  </Button>
                </div>
              )}
              <SuperDocEditor
                key={editorMountKey}
                ref={editorRef}
                document={templateFile}
                user={editorUser}
                isInternal={true}
                hideToolbar={false}
                contained={true}
                measurementUnit={SUPERDOC_MEASUREMENT_UNIT}
                ui={templateUiConfig}
                uiDisplayFallbackFont={SUPERDOC_DISPLAY_FONT}
                zoom={SUPERDOC_ZOOM_CONFIG}
                className="h-full w-full"
                onReady={({ superdoc }) => {
                  editorReadyRef.current = true;
                  void ensureSuperDocTheme();
                  resetSuperDocScrollToTop(editorCanvasRef.current);
                  localizeSuperDocUi(editorCanvasRef.current);
                  attachSuperDocObservers(superdoc);
                }}
                onEditorCreate={() => {
                  injectVariableStyles();
                }}
                onEditorDestroy={() => {
                  selectionCleanupRef.current?.();
                }}
                onEditorUpdate={() => {
                  if (editorReadyRef.current) {
                    setHasUnsavedChanges(true);
                  }
                }}
              />
            </div>
          )}
        </div>

        <VariableMappingDialog
          open={mappingDialogOpen}
          onOpenChange={setMappingDialogOpen}
          variableKey={mappingTarget.key}
          mode={mappingTarget.mode}
          mappingTarget={mappingTarget}
          onSelect={handleReplaceVariable}
        />
        <TemplateSimulationModal
          open={simulationOpen}
          onOpenChange={setSimulationOpen}
          templateBase64={simulationBase64}
          templateName={templateName}
        />
        {confirmationDialog}
      </div>
    );
  }

  // Embutido, a lista não existe: o painel da esteira hospeda só o editor (o
  // cadastro abre sozinho no efeito de montagem) e o `null` cobre o instante
  // entre abrir o painel e o modelo em branco ficar pronto.
  if (embedded) return null;

  return (
    <div className="flex flex-col h-full bg-muted p-4 sm:p-6 lg:p-8">
      <PageHeader title="Modelos de Contrato" description="Crie e gerencie templates de contratos.">
        <Button onClick={handleCreateNew} className="w-full sm:w-auto">
          <Plus className="w-4 h-4" /> Novo Modelo
        </Button>
      </PageHeader>

      {loading ? (
        <div className="flex justify-center py-12 text-muted-foreground">
          Carregando modelos...
        </div>
      ) : templates.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="Nenhum modelo encontrado"
          message="Crie seu primeiro modelo de contrato para usar na esteira digital."
          action={
            <Button variant="outline" onClick={handleCreateNew}>
              Criar Modelo
            </Button>
          }
          className="bg-card shadow-sm mt-8"
        />
      ) : (
        <div className="space-y-4">
          <div className="relative max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={templateSearch}
              onChange={(event) => setTemplateSearch(event.target.value)}
              placeholder="Buscar modelo por nome, descrição ou variável..."
              aria-label="Buscar modelo de contrato"
              className="w-full rounded-xl border border-border bg-card py-2 pl-9 pr-8 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary-300 focus:outline-none focus:ring-2 focus:ring-primary-100"
            />
            {templateSearch && (
              <button
                type="button"
                onClick={() => setTemplateSearch("")}
                aria-label="Limpar busca de modelos"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>
          {(() => {
            const q = templateSearch.trim().toLowerCase();
            const filteredTemplates = sortTemplatesByPriority(
              q
                ? templates.filter(
                    (tpl) =>
                      tpl.name.toLowerCase().includes(q) ||
                      (tpl.description || "").toLowerCase().includes(q) ||
                      (tpl.variables || []).some((v) => v.toLowerCase().includes(q)),
                  )
                : templates,
            );
            if (filteredTemplates.length === 0) {
              return (
                <div className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
                  Nenhum modelo encontrado para "{templateSearch}".
                </div>
              );
            }
            return (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredTemplates.map((tpl) => {
                  const templateMeta = classifyContractTemplate(tpl);
                  return (
                  <div
                    key={tpl.id}
                    className="bg-card rounded-2xl border border-border shadow-sm p-6 flex flex-col hover:shadow-md transition-shadow"
                  >
                    <div className="flex items-start justify-between mb-4">
                      <div className="flex items-center gap-2.5">
                        <div className="p-3 bg-primary-50 text-primary-600 rounded-xl">
                          <FileText className="w-6 h-6" />
                        </div>
                        {templateMeta.label && (
                          <span
                            className={cn(
                              "px-2.5 py-0.5 rounded-full text-xs font-semibold border",
                              templateMeta.category === "SALE"
                                ? "bg-primary-50 text-primary-700 border-primary-200"
                                : "bg-status-ok-soft text-status-ok border-status-ok/30",
                            )}
                          >
                            {templateMeta.label}
                          </span>
                        )}
                      </div>
                      <div className="flex gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleDuplicate(tpl)}
                          className="size-9 text-muted-foreground hover:text-primary-600 hover:bg-primary-50"
                          title="Duplicar"
                        >
                          <Copy className="w-4 h-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleEdit(tpl)}
                          className="size-9 text-muted-foreground hover:text-status-warning hover:bg-status-warning-soft"
                          title="Editar"
                        >
                          <Edit2 className="w-4 h-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleDelete(tpl.id)}
                          className="size-9 text-muted-foreground hover:text-status-critical hover:bg-status-critical-soft"
                          title="Excluir"
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </div>

                    <h3 className="text-lg font-bold text-foreground mb-1">{tpl.name}</h3>
                    <p className="text-sm text-muted-foreground mb-4 flex-1">
                      {tpl.description || "Sem descrição"}
                    </p>

                    <div className="flex flex-wrap gap-2 mb-4">
                      {tpl.variables?.slice(0, 3).map((v) => (
                        <span
                          key={v}
                          className="px-2 py-1 bg-muted text-muted-foreground text-xs rounded font-mono"
                        >
                          {`{{${v}}}`}
                        </span>
                      ))}
                      {(tpl.variables?.length || 0) > 3 && (
                        <span className="px-2 py-1 bg-muted text-muted-foreground text-xs rounded">
                          +{(tpl.variables?.length || 0) - 3}
                        </span>
                      )}
                    </div>

                    <div className="mt-auto flex items-center justify-between gap-2 border-t border-border pt-4 text-xs text-muted-foreground">
                      <span>Atualizado em {formatUpdatedAt(tpl.updated_at)}</span>
                      <Button variant="outline" size="sm" onClick={() => handleEdit(tpl)}>
                        <Edit2 className="w-3.5 h-3.5" /> Editar
                      </Button>
                    </div>
                  </div>
                  );
                })}
              </div>
            );
          })()}
        </div>
      )}
      {confirmationDialog}
    </div>
  );
}
