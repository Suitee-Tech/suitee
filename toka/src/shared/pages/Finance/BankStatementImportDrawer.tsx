import { useCallback, useRef, useState } from "react";
import { Upload, FileText, AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "../../ui/sheet";
import { Button } from "../../ui/button";
import { formatISODateBR, formatCurrencyBRL } from "../../utils/format";
import api from "../../services/api";

// ---------------------------------------------------------------------------
// Tipos espelhando o BankStatement do backend
// ---------------------------------------------------------------------------

export interface BankEntry {
  transaction_id: string;
  date: string;         // ISO 8601
  amount: number;
  description: string;
  transaction_type: "credit" | "debit" | "";
}

export interface BankStatement {
  bank_name: string;
  account_number: string;
  period: [string, string];
  entries: BankEntry[];
  source: "ofx" | "csv";
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface BankStatementImportDrawerProps {
  open: boolean;
  onClose: () => void;
  /** Chamado quando o extrato é importado com sucesso — permite exibir os lançamentos na página pai. */
  onImport?: (statement: BankStatement) => void;
}

// ---------------------------------------------------------------------------
// Drawer
// ---------------------------------------------------------------------------

export function BankStatementImportDrawer({ open, onClose, onImport }: BankStatementImportDrawerProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statement, setStatement] = useState<BankStatement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const reset = useCallback(() => {
    setError(null);
    setStatement(null);
    setSelectedFile(null);
    setLoading(false);
  }, []);

  const handleClose = useCallback(() => {
    reset();
    onClose();
  }, [reset, onClose]);

  // Detecta o formato pelo nome do arquivo
  const detectFormat = (filename: string): "ofx" | "csv" | null => {
    const lower = filename.toLowerCase();
    if (lower.endsWith(".ofx") || lower.endsWith(".txt")) return "ofx";
    if (lower.endsWith(".csv")) return "csv";
    return null;
  };

  const processFile = useCallback(async (file: File) => {
    const format = detectFormat(file.name);
    if (!format) {
      setError("Formato não suportado. Envie um arquivo .ofx, .txt (OFX) ou .csv.");
      return;
    }

    setSelectedFile(file);
    setError(null);
    setStatement(null);
    setLoading(true);

    try {
      const form = new FormData();
      form.append("file", file);
      form.append("format", format);

      const res = await api.post<{ data: BankStatement }>("/bank-statement/import", form, {
        headers: { "Content-Type": "multipart/form-data" },
      });

      const stmt = res.data.data;
      setStatement(stmt);
      onImport?.(stmt);
      toast.success(`${stmt.entries?.length ?? 0} lançamento(s) importado(s) do extrato.`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Erro ao importar extrato.";
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [onImport]);

  const handleFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void processFile(file);
  }, [processFile]);

  const handleDrop = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) void processFile(file);
  }, [processFile]);

  const handleDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(true);
  }, []);

  const handleDragLeave = useCallback(() => setDragging(false), []);

  return (
    <Sheet open={open} onOpenChange={(next) => { if (!next) handleClose(); }}>
      {/* Padrão UX: p-0 + gap-0 + overflow-hidden para controlar scroll apenas no body; expandable sempre ativo */}
      <SheetContent side="right" expandable className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        {/* Cabeçalho com borda inferior separadora e espaço para os botões expand+close absolutos */}
        <SheetHeader className="border-b border-border px-6 py-4 pr-14 space-y-0">
          <SheetTitle className="text-lg font-semibold text-foreground">Importar Extrato Bancário</SheetTitle>
          <SheetDescription className="text-label text-muted-foreground mt-0.5">
            Importe um extrato OFX (Itaú, Bradesco, BB, etc.) ou CSV para visualizar os lançamentos
            e cruzar manualmente com as cobranças do sistema.
          </SheetDescription>
        </SheetHeader>

        {/* Corpo com scroll independente */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">

        {/* Dropzone */}
        {!statement && (
          <div
            onDrop={handleDrop}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            aria-label="Área de upload do extrato bancário. Clique ou arraste um arquivo OFX ou CSV."
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") fileInputRef.current?.click(); }}
            className={[
              "border-2 border-dashed rounded-xl p-10 text-center cursor-pointer transition-colors",
              dragging ? "border-primary-500 bg-primary-50" : "border-border hover:border-primary-400 hover:bg-muted/40",
            ].join(" ")}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".ofx,.csv,.txt"
              className="hidden"
              onChange={handleFileChange}
            />
            {loading ? (
              <div className="flex flex-col items-center gap-2">
                <Loader2 className="w-10 h-10 text-primary-600 animate-spin" />
                <p className="text-label text-muted-foreground">Processando extrato…</p>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3">
                <Upload className="w-10 h-10 text-muted-foreground" />
                <div>
                  <p className="font-medium text-foreground">Arraste o arquivo aqui</p>
                  <p className="text-label text-muted-foreground mt-0.5">
                    ou <span className="text-primary-600 underline">selecione do computador</span>
                  </p>
                </div>
                <p className="text-caption text-muted-foreground">Formatos suportados: .ofx, .txt (OFX v1), .csv</p>
              </div>
            )}
          </div>
        )}

        {/* Erro */}
        {error && (
          <div className="mt-4 flex items-start gap-2 rounded-lg bg-status-critical-soft border border-status-critical/30 p-3 text-status-critical">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
            <div>
              <p className="text-label font-medium">Erro ao importar</p>
              <p className="text-caption mt-0.5">{error}</p>
            </div>
          </div>
        )}

        {/* Resultado: lista de lançamentos */}
        {statement && (
          <div className="mt-2 space-y-4">
            {/* Cabeçalho do extrato */}
            <div className="flex items-start gap-3 rounded-lg bg-status-ok-soft border border-status-ok/30 p-3">
              <CheckCircle2 className="w-5 h-5 text-status-ok mt-0.5 shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-label font-semibold text-status-ok">
                  {statement.entries?.length ?? 0} lançamento(s) importado(s)
                </p>
                <div className="flex flex-wrap gap-x-4 gap-y-0.5 mt-1 text-caption text-status-ok">
                  {statement.bank_name && <span>Banco: <strong>{statement.bank_name}</strong></span>}
                  {statement.account_number && <span>Conta: <strong>{statement.account_number}</strong></span>}
                  {statement.period[0] && (
                    <span>
                      Período: <strong>{formatISODateBR(statement.period[0])}</strong>
                      {" → "}
                      <strong>{formatISODateBR(statement.period[1])}</strong>
                    </span>
                  )}
                </div>
              </div>
              <button
                onClick={reset}
                aria-label="Importar outro arquivo"
                className="text-status-ok hover:text-status-ok/80 transition-colors"
              >
                <FileText className="w-4 h-4" />
              </button>
            </div>

            {/* Tabela de lançamentos */}
            <div className="rounded-lg border border-border overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted/60">
                    <tr>
                      <th className="px-3 py-2 text-left text-caption font-medium text-muted-foreground">Data</th>
                      <th className="px-3 py-2 text-left text-caption font-medium text-muted-foreground">Descrição</th>
                      <th className="px-3 py-2 text-right text-caption font-medium text-muted-foreground">Valor</th>
                      <th className="px-3 py-2 text-left text-caption font-medium text-muted-foreground">Tipo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {(statement.entries ?? []).map((entry, idx) => (
                      <tr key={entry.transaction_id || idx} className="hover:bg-muted/30">
                        <td className="px-3 py-2 text-caption text-muted-foreground whitespace-nowrap">
                          {formatISODateBR(entry.date)}
                        </td>
                        <td className="px-3 py-2 max-w-xs truncate" title={entry.description}>
                          {entry.description || <span className="text-muted-foreground italic">—</span>}
                        </td>
                        <td className={[
                          "px-3 py-2 text-right font-medium tabular-nums whitespace-nowrap",
                          entry.amount > 0 ? "text-status-ok" : "text-status-critical",
                        ].join(" ")}>
                          {formatCurrencyBRL(entry.amount)}
                        </td>
                        <td className="px-3 py-2">
                          <span className={[
                            "inline-flex items-center rounded-full px-2 py-0.5 text-caption font-medium",
                            entry.transaction_type === "credit"
                              ? "bg-status-ok-soft text-status-ok"
                              : entry.transaction_type === "debit"
                              ? "bg-status-critical-soft text-status-critical"
                              : "bg-muted text-muted-foreground",
                          ].join(" ")}>
                            {entry.transaction_type === "credit" ? "Crédito" : entry.transaction_type === "debit" ? "Débito" : "—"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

          </div>
        )}

        </div>{/* fim do body scrollável */}

        {/* Rodapé com ações principais quando o extrato está carregado */}
        {statement && (
          <SheetFooter className="flex-row justify-end gap-2 border-t border-border bg-background px-6 py-4">
            <Button variant="outline" onClick={reset}>
              Importar outro
            </Button>
            <Button onClick={handleClose}>
              Fechar
            </Button>
          </SheetFooter>
        )}
      </SheetContent>
    </Sheet>
  );
}
