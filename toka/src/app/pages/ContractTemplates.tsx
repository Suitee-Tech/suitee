import { useState, useEffect, useRef } from "react";
import { Plus, Edit2, Trash2, Copy, FileText, Save, X } from "lucide-react";
import { templateService, ContractTemplate } from "../services/template.service";
import { SuperDocEditor, SuperDocRef } from "@superdoc-dev/react";
import "@superdoc-dev/react/style.css";
import { toast } from "sonner";
import { BlankDOCX, getFileObject } from "superdoc";

const EDITOR_USER = { name: "Admin", email: "admin@toka.com" };

const base64ToFile = (base64: string, filename: string): File => {
  try {
    // Extract base64 content if it has data URL prefix
    const base64Data = base64.includes(',') ? base64.split(',')[1] : base64;
    const bstr = atob(base64Data);
    let n = bstr.length;
    const u8arr = new Uint8Array(n);
    while (n--) {
      u8arr[n] = bstr.charCodeAt(n);
    }
    return new File([u8arr], filename, { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
  } catch (e) {
    console.error("Failed to convert base64 to file", e);
    return new File([], filename); // Fallback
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

export function ContractTemplates() {
  const [templates, setTemplates] = useState<ContractTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingTemplate, setEditingTemplate] = useState<ContractTemplate | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [templateDesc, setTemplateDesc] = useState("");
  const [templateFile, setTemplateFile] = useState<File | null>(null);

  const editorRef = useRef<SuperDocRef>(null);

  useEffect(() => {
    loadTemplates();
  }, []);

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
      // Fallback tiny valid docx base64 if needed, but getFileObject should work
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

      // Export as DOCX blobs
      const blobs = await superdoc.exportEditorsToDOCX();
      if (!blobs || blobs.length === 0) {
        toast.error("Erro ao gerar arquivo do modelo");
        return;
      }
      
      const docxBlob = blobs[0];
      const base64Content = await fileToBase64(docxBlob);

      // Extract variables from HTML or text content. 
      // Superdoc has a getHTML() method, we can regex for {{variable}}
      const htmls = superdoc.getHTML();
      const textContent = htmls.join(" ");
      const varRegex = /{{([^}]+)}}/g;
      const vars = new Set<string>();
      let match;
      while ((match = varRegex.exec(textContent)) !== null) {
        vars.add(match[1].trim());
      }

      if (isCreating) {
        await templateService.create({
          name: templateName,
          description: templateDesc,
          content: base64Content,
          variables: Array.from(vars),
        });
        toast.success("Modelo criado com sucesso");
      } else if (editingTemplate) {
        await templateService.update(editingTemplate.id, {
          name: templateName,
          description: templateDesc,
          content: base64Content,
          variables: Array.from(vars),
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
      <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-900">
        <div className="flex items-center justify-between px-6 py-4 bg-white border-b border-slate-200">
          <div className="flex flex-col gap-2">
            <h2 className="text-xl font-bold text-slate-900">
              {isCreating ? "Novo Modelo de Contrato" : "Editar Modelo"}
            </h2>
            <div className="flex items-center gap-4">
              <input 
                type="text" 
                placeholder="Nome do Modelo" 
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
                className="px-3 py-1.5 border border-slate-300 rounded-md text-sm min-w-[250px]"
              />
              <input 
                type="text" 
                placeholder="Descrição (opcional)" 
                value={templateDesc}
                onChange={(e) => setTemplateDesc(e.target.value)}
                className="px-3 py-1.5 border border-slate-300 rounded-md text-sm min-w-[300px]"
              />
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button 
              onClick={() => {
                setIsCreating(false);
                setEditingTemplate(null);
                setTemplateFile(null);
              }}
              className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg text-sm font-medium transition-colors flex items-center gap-2"
            >
              <X className="w-4 h-4" /> Cancelar
            </button>
            <button 
              onClick={handleSaveTemplate}
              className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium hover:bg-indigo-700 transition-colors flex items-center gap-2 shadow-sm"
            >
              <Save className="w-4 h-4" /> Salvar Modelo
            </button>
          </div>
        </div>
        
        <div className="flex-1 overflow-hidden relative bg-slate-100 p-4">
            <div className="absolute top-4 right-4 z-10 bg-white p-4 rounded-lg shadow-lg border border-slate-200 w-64">
                <h4 className="font-semibold text-sm mb-2 text-slate-800">Variáveis Disponíveis</h4>
                <p className="text-xs text-slate-500 mb-3">Use o formato {'{{nome_da_variavel}}'} no documento.</p>
                <ul className="text-xs space-y-2 text-indigo-600 font-mono">
                    <li>{`{{buyer_name}}`}</li>
                    <li>{`{{buyer_document}}`}</li>
                    <li>{`{{seller_name}}`}</li>
                    <li>{`{{property_address}}`}</li>
                    <li>{`{{deal_value}}`}</li>
                    <li>{`{{current_date}}`}</li>
                </ul>
            </div>
          {templateFile && (
            <div className="h-full w-full bg-white shadow-sm border border-slate-200 rounded-xl overflow-hidden">
                <SuperDocEditor 
                    ref={editorRef} 
                    document={templateFile}
                    user={EDITOR_USER}
                    isInternal={true}
                    hideToolbar={false}
                />
            </div>
          )}
        </div>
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
          className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 transition-colors shadow-sm"
        >
          <Plus className="w-4 h-4" /> Novo Modelo
        </button>
      </div>

      {loading ? (
        <div className="flex justify-center py-12 text-slate-500">Carregando modelos...</div>
      ) : templates.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 bg-white rounded-2xl border border-slate-200 shadow-sm">
            <FileText className="w-12 h-12 text-slate-300 mb-4" />
            <h3 className="text-lg font-medium text-slate-900 mb-1">Nenhum modelo encontrado</h3>
            <p className="text-slate-500 text-sm mb-6">Crie seu primeiro modelo de contrato para usar na esteira digital.</p>
            <button 
                onClick={handleCreateNew}
                className="px-4 py-2 bg-indigo-50 text-indigo-700 font-medium text-sm rounded-lg hover:bg-indigo-100 transition-colors"
            >
                Criar Modelo
            </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {(templates || []).map(tpl => (
            <div key={tpl.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 flex flex-col hover:shadow-md transition-shadow">
              <div className="flex items-start justify-between mb-4">
                <div className="p-3 bg-indigo-50 text-indigo-600 rounded-xl">
                  <FileText className="w-6 h-6" />
                </div>
                <div className="flex gap-1">
                  <button onClick={() => handleDuplicate(tpl)} className="p-2 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors" title="Duplicar">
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
