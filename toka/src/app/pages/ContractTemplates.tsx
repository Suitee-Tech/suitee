import { useState, useEffect, useRef, useCallback } from "react";
import { Plus, Edit2, Trash2, Copy, FileText, Save, X, Maximize2, Minimize2, Upload } from "lucide-react";
import { templateService, ContractTemplate } from "../services/template.service";
import { SuperDocEditor, SuperDocRef } from "@superdoc-dev/react";
import "@superdoc-dev/react/style.css";
import { EmptyState } from "../components/ui/EmptyState";
import { toast } from "sonner";
import { BlankDOCX, getFileObject } from "superdoc";
import PizZip from "pizzip";
import type { Plugin as PluginType } from "prosemirror-state";
import type { Decoration as DecorationType, DecorationSet as DecorationSetType } from "prosemirror-view";
import { useVariableDetection } from "../hooks/useVariableDetection";
import { VariableSidebar } from "../components/contract-editor/VariableSidebar";
import { VariableMappingDialog } from "../components/contract-editor/VariableMappingDialog";
import { TextToVariablePopover } from "../components/contract-editor/TextToVariablePopover";

const EDITOR_USER = { name: "Admin", email: "admin@suitee.com" };

const base64ToFile = (base64: string, filename: string): File => {
  try {
    let base64Data = base64.includes(',') ? base64.split(',')[1] : base64;
    // Handle specific URL-safe characters and whitespace
    base64Data = base64Data.replace(/-/g, '+').replace(/_/g, '/').replace(/\s/g, '');
    
    // Add padding if missing to ensure valid base64
    while (base64Data.length % 4 !== 0) {
      base64Data += '=';
    }
    
    const bstr = atob(base64Data);
    let n = bstr.length;
    const u8arr = new Uint8Array(n);
    while (n--) {
      u8arr[n] = bstr.charCodeAt(n);
    }
    return new File([u8arr], filename, { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
  } catch (e) {
    console.error("Failed to convert base64 to file", e);
    return new File([], filename);
  }
};

const fileToBase64 = (file: File | Blob): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = (error) => reject(error);
  });
};

// CSS injection for ProseMirror classes since we don't have direct access
// to the editor's shadow DOM stylesheet from tailwind.css reliably in some setups
const injectVariableStyles = () => {
  if (document.getElementById('superdoc-variable-styles')) return;
  const style = document.createElement('style');
  style.id = 'superdoc-variable-styles';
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
  `;
  document.head.appendChild(style);
};

// Plugin to highlight {{variables}} in the editor
const createVariableHighlightPlugin = (): PluginType => {
  injectVariableStyles();
  
  // Require ProseMirror modules dynamically since they might not be in the global context
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { Plugin } = require("prosemirror-state");
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { Decoration, DecorationSet } = require("prosemirror-view");

  return new Plugin({
    state: {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      init(_: any, instance: any) {
        return decorateVariables(instance.doc, Decoration, DecorationSet);
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      apply(tr: any, old: any) {
        if (tr.docChanged) {
          return decorateVariables(tr.doc, Decoration, DecorationSet);
        }
        return old.map(tr.mapping, tr.doc);
      }
    },
    props: {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      decorations(this: any, state: any) {
        return this.getState(state);
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      handleClick(view: any, pos: number, event: any) {
        const target = event.target as HTMLElement;
        const highlight = target.closest('.variable-highlight') as HTMLElement | null;
        if (highlight) {
          const text = highlight.textContent || "";
          if (/^\{\{[a-zA-Z0-9_]+\}\}$/.test(text.trim())) {
             const key = text.trim().replace(/[{}]/g, "");
             
             try {
                // Try to set selection exactly over the variable
                // eslint-disable-next-line @typescript-eslint/no-var-requires
                const { TextSelection } = require("prosemirror-state");
                const $pos = view.state.doc.resolve(pos);
                const parentText = $pos.parent.textContent;
                
                const regex = new RegExp(`\\{\\{${key}\\}\\}`, 'g');
                let match;
                let closestStart = -1;
                
                while ((match = regex.exec(parentText)) !== null) {
                  const matchStart = match.index;
                  const matchEnd = match.index + match[0].length;
                  if ($pos.parentOffset >= matchStart && $pos.parentOffset <= matchEnd) {
                    closestStart = matchStart;
                    break;
                  }
                }
                
                if (closestStart !== -1) {
                   const startPos = $pos.pos - $pos.parentOffset + closestStart;
                   const endPos = startPos + text.trim().length;
                   view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, startPos, endPos)));
                }
             // eslint-disable-next-line no-empty
             } catch(e) {}

             window.dispatchEvent(new CustomEvent('variable-clicked', { detail: { key, pos } }));
             return true;
          }
        }
        return false;
      }
    }
  });
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function decorateVariables(doc: any, Decoration: any, DecorationSet: any) {
  const decorations: DecorationType[] = [];
  const regex = /\{\{([a-zA-Z0-9_]+)\}\}/g;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  doc.descendants((node: any, pos: number) => {
    if (node.isText) {
      let match;
      const text = node.text || "";
      while ((match = regex.exec(text)) !== null) {
        const start = pos + match.index;
        const end = start + match[0].length;
        decorations.push(
          Decoration.inline(start, end, {
            class: "variable-highlight",
            nodeName: "span"
          })
        );
      }
    }
  });

  return DecorationSet.create(doc, decorations);
}

export function ContractTemplates() {
  const [templates, setTemplates] = useState<ContractTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingTemplate, setEditingTemplate] = useState<ContractTemplate | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [templateDesc, setTemplateDesc] = useState("");
  const [templateFile, setTemplateFile] = useState<File | null>(null);
  const [isFullScreen, setIsFullScreen] = useState(false);

  // Variable mapping dialog state
  const [mappingDialogOpen, setMappingDialogOpen] = useState(false);
  const [mappingTarget, setMappingTarget] = useState<{ key: string; mode: "map" | "remap"; oldKey?: string; isSingleReplace?: boolean }>({ key: "", mode: "map" });

  const [isDraggingOverEditor, setIsDraggingOverEditor] = useState(false);

  const editorRef = useRef<SuperDocRef>(null);
  const pmEditorRef = useRef<any>(null);
  const editorCanvasRef = useRef<HTMLDivElement>(null);
  const detection = useVariableDetection(editorRef);

  // Drag-and-drop variable chips into the SuperDoc editor.
  // SuperDoc uses a dual-editor architecture: a hidden ProseMirror contenteditable
  // off-screen and a visible "presentation editor" (painted pages). SuperDoc has its
  // own drop handler with hitTest(clientX, clientY) that maps visual coordinates to
  // ProseMirror positions. We must NOT intercept the drop — instead we let SuperDoc
  // handle it natively, and only add visual feedback + a fallback.
  useEffect(() => {
    const canvas = editorCanvasRef.current;
    if (!canvas) return;

    let dragCounter = 0;

    // Capture-phase dragover: call preventDefault to ensure browser allows the drop,
    // even if SuperDoc's own dragover doesn't recognize the payload type.
    // We do NOT call stopPropagation so SuperDoc's handlers still fire.
    const onDragOver = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("text/plain")) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";

      // Show cursor position during drag
      const superdoc = editorRef.current?.getInstance();
      const editor = superdoc?.activeEditor || pmEditorRef.current;
      if (editor && editor.view) {
        try {
          // Use PresentationEditor for accurate layout mapping if available
          let posInfo;
          if (editor.presentationEditor && typeof editor.presentationEditor.posAtCoords === 'function') {
            posInfo = editor.presentationEditor.posAtCoords({ clientX: e.clientX, clientY: e.clientY });
          } else {
            posInfo = editor.view.posAtCoords({ left: e.clientX, top: e.clientY });
          }

          if (posInfo && posInfo.pos != null) {
            try {
              const { TextSelection } = require("prosemirror-state");
              editor.view.dispatch(
                editor.view.state.tr.setSelection(TextSelection.create(editor.view.state.doc, posInfo.pos))
              );
            } catch (err) {
              // Fallback if require is not available
              editor.view.dispatch(
                editor.view.state.tr.setSelection(
                  // @ts-ignore
                  editor.view.state.selection.constructor.create(editor.view.state.doc, posInfo.pos)
                )
              );
            }
          }
        } catch (err) {
          console.error("Failed to set cursor position", err);
        }
      }
    };

    const onDragEnter = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("text/plain")) return;
      dragCounter++;
      if (dragCounter === 1) setIsDraggingOverEditor(true);
    };

    const onDragLeave = () => {
      dragCounter--;
      if (dragCounter <= 0) {
        dragCounter = 0;
        setIsDraggingOverEditor(false);
      }
    };

    // Bubble-phase drop fallback: only fires if SuperDoc did NOT handle the drop
    // (SuperDoc calls stopPropagation when it handles a drop, preventing bubble).
    const onDropFallback = (e: DragEvent) => {
      dragCounter = 0;
      setIsDraggingOverEditor(false);

      const text = e.dataTransfer?.getData("text/plain");
      if (!text || !/^\{\{.+\}\}$/.test(text)) return;

      e.preventDefault();

      const superdoc = editorRef.current?.getInstance();
      const editor = superdoc?.activeEditor || pmEditorRef.current;
      
      if (editor && editor.view) {
        try {
          // Use PresentationEditor for accurate layout mapping if available
          let posInfo;
          if (editor.presentationEditor && typeof editor.presentationEditor.posAtCoords === 'function') {
            posInfo = editor.presentationEditor.posAtCoords({ clientX: e.clientX, clientY: e.clientY });
          } else {
            posInfo = editor.view.posAtCoords({ left: e.clientX, top: e.clientY });
          }
          
          if (posInfo && posInfo.pos != null) {
             editor.view.dispatch(
               editor.view.state.tr.insert(posInfo.pos, editor.view.state.schema.text(text))
             );
          } else {
             // Fallback to inserting at the current cursor selection
             editor.view.dispatch(
               editor.view.state.tr.insertText(text)
             );
          }
          
          editor.focus();
        } catch (err) {
          console.error("Failed to insert text", err);
        }
        setTimeout(() => detection.triggerScan(), 500);
        toast.success(`Variável ${text} inserida no documento`);
      } else {
        // Fallback if editor instance is not available
        const editableEl = canvas.querySelector('[contenteditable="true"]') as HTMLElement | null;
        if (editableEl) {
          editableEl.focus();
          document.execCommand("insertText", false, text);
          setTimeout(() => detection.triggerScan(), 500);
          toast.success(`Variável ${text} inserida no documento`);
        } else {
          navigator.clipboard.writeText(text);
          toast.info(`Variável ${text} copiada — cole no documento com Ctrl+V`);
        }
      }
    };

    // dragend fires on the drag source when any drag finishes — use it to
    // trigger a re-scan regardless of how the drop was handled.
    const onDragEnd = () => {
      dragCounter = 0;
      setIsDraggingOverEditor(false);
      setTimeout(() => detection.triggerScan(), 800);
    };

    canvas.addEventListener("dragover", onDragOver, true);     // capture
    canvas.addEventListener("dragenter", onDragEnter, true);   // capture
    canvas.addEventListener("dragleave", onDragLeave, true);   // capture
    canvas.addEventListener("drop", onDropFallback, false);    // bubble (fallback)
    window.addEventListener("dragend", onDragEnd, false);      // any drag end

    return () => {
      canvas.removeEventListener("dragover", onDragOver, true);
      canvas.removeEventListener("dragenter", onDragEnter, true);
      canvas.removeEventListener("dragleave", onDragLeave, true);
      canvas.removeEventListener("drop", onDropFallback, false);
      window.removeEventListener("dragend", onDragEnd, false);
    };
  }, [detection, templateFile]);

  useEffect(() => {
    loadTemplates();
  }, []);

  useEffect(() => {
    const handleVariableClicked = (e: Event) => {
      const customEvent = e as CustomEvent<{key: string, pos: number}>;
      const { key, pos } = customEvent.detail;
      
      const isIdentified = detection.identifiedVars.some(v => v.key === key);
      setMappingTarget({ key, mode: isIdentified ? "remap" : "map", isSingleReplace: true });
      setMappingDialogOpen(true);
    };

    window.addEventListener('variable-clicked', handleVariableClicked);
    return () => window.removeEventListener('variable-clicked', handleVariableClicked);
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
      const file = await getFileObject(BlankDOCX, "blank.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
      return file;
    } catch (e) {
      console.error("Failed to load blank docx", e);
      return new File([], "blank.docx");
    }
  };

  const handleCreateNew = async () => {
    setIsCreating(true);
    setEditingTemplate(null);
    setTemplateName("");
    setTemplateDesc("");
    const file = await loadBlankDocx();
    setTemplateFile(file);
  };

  const handleEdit = (tpl: ContractTemplate) => {
    setIsCreating(false);
    setEditingTemplate(tpl);
    setTemplateName(tpl.name);
    setTemplateDesc(tpl.description || "");
    const file = base64ToFile(tpl.content, `${tpl.name}.docx`);
    setTemplateFile(file);
  };

  const handleImportDocx = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.name.endsWith('.docx') && file.type !== 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
      toast.error('Por favor, selecione um arquivo .docx válido');
      return;
    }

    setTemplateFile(file);
    toast.success("Documento importado com sucesso!");
    e.target.value = '';
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Tem certeza que deseja excluir este modelo?")) return;
    try {
      await templateService.delete(id);
      toast.success("Modelo excluído com sucesso");
      loadTemplates();
    } catch (e) {
      toast.error("Erro ao excluir modelo");
    }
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

  const handleInsertVariable = useCallback((key: string) => {
    navigator.clipboard.writeText(`{{${key}}}`);
    toast.success(`Copiado: {{${key}}}`);
  }, []);

  const handleMapVariable = useCallback((key: string) => {
    setMappingTarget({ key, mode: "map" });
    setMappingDialogOpen(true);
  }, []);

  const handleRemapVariable = useCallback((key: string) => {
    setMappingTarget({ key, mode: "remap" });
    setMappingDialogOpen(true);
  }, []);

  const handleReplaceVariable = useCallback(async (oldKey: string, newKey: string, isSingleReplace?: boolean) => {
    if (oldKey === newKey) return;

    const superdoc = editorRef.current?.getInstance();
    const editor = superdoc?.activeEditor || pmEditorRef.current;
    if (!superdoc || !editor || !editor.view) return;

    try {
      if (isSingleReplace) {
        // Get the current selection which we set during click
        const { state, dispatch } = editor.view;
        const { from, to } = state.selection;
        
        // Ensure the selection contains the old variable before replacing
        const textInSelection = state.doc.textBetween(from, to);
        
        if (textInSelection.includes(`{{${oldKey}}}`)) {
          dispatch(state.tr.replaceWith(from, to, state.schema.text(`{{${newKey}}}`)));
          toast.success(`Variável atualizada para {{${newKey}}}`);
          setTimeout(() => detection.triggerScan(), 500);
          return;
        }
      }

      // Bulk replacement via docx XML
      const blobs = await superdoc.exportEditorsToDOCX();
      if (!blobs || blobs.length === 0) return;

      const arrayBuffer = await blobs[0].arrayBuffer();
      const zip = new PizZip(arrayBuffer);

      // Replace in all XML parts of the DOCX
      const xmlParts = ["word/document.xml", "word/header1.xml", "word/header2.xml", "word/header3.xml", "word/footer1.xml", "word/footer2.xml", "word/footer3.xml"];

      for (const partName of xmlParts) {
        const part = zip.file(partName);
        if (part) {
          let content = part.asText();
          // Replace the variable pattern, handling XML tags that may split the variable
          // First try simple replacement
          const oldPattern = `{{${oldKey}}}`;
          const newPattern = `{{${newKey}}}`;
          content = content.split(oldPattern).join(newPattern);
          zip.file(partName, content);
        }
      }

      const out = zip.generate({ type: "arraybuffer" });
      const newFile = new File(
        [out],
        templateFile?.name || "template.docx",
        { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }
      );

      setTemplateFile(newFile);
      toast.success(`Variável {{${oldKey}}} substituída por {{${newKey}}}`);

      // Force re-scan after a short delay for the editor to reload
      setTimeout(() => detection.triggerScan(), 1000);
    } catch (e) {
      console.error("Error replacing variable", e);
      toast.error("Erro ao substituir variável no documento");
    }
  }, [templateFile, detection]);

  const handleCreateVariableFromText = useCallback(async (selectedText: string, variableKey: string) => {
    const superdoc = editorRef.current?.getInstance();
    if (!superdoc) return;

    try {
      const blobs = await superdoc.exportEditorsToDOCX();
      if (!blobs || blobs.length === 0) return;

      const arrayBuffer = await blobs[0].arrayBuffer();
      const zip = new PizZip(arrayBuffer);

      const xmlParts = ["word/document.xml", "word/header1.xml", "word/header2.xml", "word/header3.xml", "word/footer1.xml", "word/footer2.xml", "word/footer3.xml"];

      let replaced = false;
      for (const partName of xmlParts) {
        const part = zip.file(partName);
        if (part) {
          let content = part.asText();
          // Try to find the selected text in the XML content
          // Note: The text may be split across XML runs, so we try plain text first
          if (content.includes(selectedText)) {
            content = content.replace(selectedText, `{{${variableKey}}}`);
            zip.file(partName, content);
            replaced = true;
          }
        }
      }

      if (!replaced) {
        // Fallback: copy to clipboard for manual paste
        navigator.clipboard.writeText(`{{${variableKey}}}`);
        toast.info(`Variável {{${variableKey}}} copiada. Substitua o texto selecionado manualmente.`);
        return;
      }

      const out = zip.generate({ type: "arraybuffer" });
      const newFile = new File(
        [out],
        templateFile?.name || "template.docx",
        { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }
      );

      setTemplateFile(newFile);
      setTimeout(() => detection.triggerScan(), 1000);
    } catch (e) {
      console.error("Error creating variable from text", e);
      navigator.clipboard.writeText(`{{${variableKey}}}`);
      toast.info(`Variável {{${variableKey}}} copiada. Substitua o texto manualmente.`);
    }
  }, [templateFile, detection]);

  const handleSaveTemplate = async () => {
    if (!templateName.trim()) {
      toast.error("Nome do modelo é obrigatório");
      return;
    }

    try {
      const superdoc = editorRef.current?.getInstance();
      if (!superdoc) {
        toast.error("Editor não inicializado");
        return;
      }

      // Use detection state for variable info
      if (detection.unidentifiedKeys.length > 0) {
        if (!confirm(`Existem ${detection.unidentifiedKeys.length} variáveis não identificadas no modelo (${detection.unidentifiedKeys.join(", ")}). Deseja salvar mesmo assim?`)) {
          return;
        }
      }

      const blobs = await superdoc.exportEditorsToDOCX();
      if (!blobs || blobs.length === 0) {
        toast.error("Erro ao gerar arquivo do modelo");
        return;
      }

      const docxBlob = blobs[0];
      const base64Content = await fileToBase64(docxBlob);

      if (isCreating) {
        await templateService.create({
          name: templateName,
          description: templateDesc,
          content: base64Content,
          variables: detection.allFoundKeys,
        });
        toast.success("Modelo criado com sucesso");
      } else if (editingTemplate) {
        await templateService.update(editingTemplate.id, {
          name: templateName,
          description: templateDesc,
          content: base64Content,
          variables: detection.allFoundKeys,
        });
        toast.success("Modelo atualizado com sucesso");
      }

      setIsCreating(false);
      setEditingTemplate(null);
      setTemplateFile(null);
      loadTemplates();
    } catch (e) {
      console.error(e);
      toast.error("Erro ao salvar modelo");
    }
  };

  if (isCreating || editingTemplate) {
    return (
        <div className={isFullScreen ? "fixed inset-0 z-50 bg-white flex flex-col" : "flex flex-col h-full bg-slate-100 dark:bg-slate-900"}>
          {/* Toolbar */}
          <div className="bg-white border-b border-slate-200 shadow-sm relative z-10">
            {/* Top row: title + actions */}
            <div className="flex items-center justify-between px-5 py-2.5">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  onClick={() => {
                    setIsCreating(false);
                    setEditingTemplate(null);
                    setTemplateFile(null);
                    setIsFullScreen(false);
                  }}
                  className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-colors shrink-0"
                  title="Voltar"
                >
                  <X className="w-4 h-4" />
                </button>
                <div className="h-5 w-px bg-slate-200" />
                <input
                  type="text"
                  placeholder="Nome do modelo..."
                  value={templateName}
                  onChange={(e) => setTemplateName(e.target.value)}
                  className="px-0 py-1 bg-transparent border-none text-base font-semibold text-slate-900 placeholder:text-slate-400 placeholder:font-normal min-w-[200px] focus:outline-none"
                />
                <span className="text-slate-300 shrink-0">|</span>
                <input
                  type="text"
                  placeholder="Descrição (opcional)"
                  value={templateDesc}
                  onChange={(e) => setTemplateDesc(e.target.value)}
                  className="px-0 py-1 bg-transparent border-none text-sm text-slate-500 placeholder:text-slate-400 min-w-[180px] focus:outline-none"
                />
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <TextToVariablePopover onCreateVariable={handleCreateVariableFromText} />
                <div className="h-5 w-px bg-slate-200" />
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
                    className="px-3 py-1.5 text-slate-600 hover:bg-slate-100 rounded-lg text-sm font-medium transition-colors flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-4 h-4" /> Importar
                  </label>
                </div>
                <button
                  onClick={() => setIsFullScreen(!isFullScreen)}
                  className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
                  title={isFullScreen ? "Sair da Tela Cheia" : "Tela Cheia"}
                >
                  {isFullScreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </button>
                <div className="h-5 w-px bg-slate-200" />
                <button
                  onClick={handleSaveTemplate}
                  className="px-4 py-1.5 bg-primary-600 text-white rounded-lg text-sm font-semibold hover:bg-primary-700 transition-colors flex items-center gap-1.5 shadow-sm"
                >
                  <Save className="w-4 h-4" /> Salvar
                </button>
              </div>
            </div>
          </div>

          {/* Editor workspace */}
          <div className="flex-1 overflow-hidden flex">
            {/* Sidebar */}
            <div className="w-80 shrink-0 border-r border-slate-200 bg-white flex flex-col overflow-hidden">
              <VariableSidebar
                detection={detection}
                onTriggerScan={detection.triggerScan}
                onInsertVariable={handleInsertVariable}
                onMapVariable={handleMapVariable}
                onRemapVariable={handleRemapVariable}
              />
            </div>

            {/* Document canvas */}
            {templateFile && (
              <div
                ref={editorCanvasRef}
                className="flex-1 h-full overflow-auto bg-slate-100"
              >
                <div className="flex justify-center min-h-full py-6 px-4">
                  <div className={`w-full max-w-[850px] bg-white rounded-lg shadow-md min-h-full transition-all duration-150 ${
                    isDraggingOverEditor
                      ? "ring-2 ring-primary-400 ring-offset-2 border border-primary-300 shadow-lg shadow-primary-100"
                      : "border border-slate-200"
                  }`}>
                    <SuperDocEditor
                      key={templateFile.name + templateFile.size}
                      ref={editorRef}
                      document={templateFile}
                      user={EDITOR_USER}
                      isInternal={true}
                      hideToolbar={false}
                      onEditorCreate={(e) => {
                        pmEditorRef.current = e.editor;
                        // Delay the decoration slightly to ensure the document is fully mounted
      setTimeout(() => {
        if (pmEditorRef.current) {
          try {
            pmEditorRef.current.registerPlugin(createVariableHighlightPlugin());
          } catch (e) {
            console.error("Plugin register error", e);
          }
        }
      }, 500);
                      }}
                    />
                  </div>
                </div>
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
        </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-900 p-6 lg:p-8">
      <div className="flex justify-between items-center mb-8">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Modelos de Contrato</h1>
          <p className="text-sm text-slate-500 mt-1">Gerencie os templates de contratos para a esteira digital.</p>
        </div>
        <button
          onClick={handleCreateNew}
          className="flex items-center gap-2 px-4 py-2 bg-primary-600 text-white text-sm font-medium rounded-lg hover:bg-primary-700 transition-colors shadow-sm"
        >
          <Plus className="w-4 h-4" /> Novo Modelo
        </button>
      </div>

      {loading ? (
        <div className="flex justify-center py-12 text-slate-500">Carregando modelos...</div>
      ) : templates.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="Nenhum modelo encontrado"
          message="Crie seu primeiro modelo de contrato para usar na esteira digital."
          action={
            <button
                onClick={handleCreateNew}
                className="px-4 py-2 bg-primary-50 text-primary-700 font-medium text-sm rounded-lg hover:bg-primary-100 transition-colors"
            >
                Criar Modelo
            </button>
          }
          className="bg-white shadow-sm mt-8"
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {(templates || []).map(tpl => (
            <div key={tpl.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 flex flex-col hover:shadow-md transition-shadow">
              <div className="flex items-start justify-between mb-4">
                <div className="p-3 bg-primary-50 text-primary-600 rounded-xl">
                  <FileText className="w-6 h-6" />
                </div>
                <div className="flex gap-1">
                  <button onClick={() => handleDuplicate(tpl)} className="p-2 text-slate-400 hover:text-primary-600 hover:bg-primary-50 rounded-lg transition-colors" title="Duplicar">
                    <Copy className="w-4 h-4" />
                  </button>
                  <button onClick={() => handleEdit(tpl)} className="p-2 text-slate-400 hover:text-amber-600 hover:bg-amber-50 rounded-lg transition-colors" title="Editar">
                    <Edit2 className="w-4 h-4" />
                  </button>
                  <button onClick={() => handleDelete(tpl.id)} className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors" title="Excluir">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <h3 className="text-lg font-bold text-slate-900 mb-1">{tpl.name}</h3>
              <p className="text-sm text-slate-500 mb-4 flex-1">{tpl.description || "Sem descrição"}</p>

              <div className="flex flex-wrap gap-2 mb-4">
                {tpl.variables?.slice(0, 3).map(v => (
                  <span key={v} className="px-2 py-1 bg-slate-100 text-slate-600 text-xs rounded font-mono">
                    {`{{${v}}}`}
                  </span>
                ))}
                {(tpl.variables?.length || 0) > 3 && (
                  <span className="px-2 py-1 bg-slate-100 text-slate-600 text-xs rounded">
                    +{(tpl.variables?.length || 0) - 3}
                  </span>
                )}
              </div>

              <div className="text-xs text-slate-400 mt-auto pt-4 border-t border-slate-100">
                Atualizado em {new Date(tpl.updated_at).toLocaleDateString('pt-BR')}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
