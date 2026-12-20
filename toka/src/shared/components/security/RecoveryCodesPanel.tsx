import { Copy, Download } from "lucide-react";
import { toast } from "sonner";
import { clsx } from "clsx";
import { Button } from "../../ui/button";

interface RecoveryCodesPanelProps {
  codes: string[];
  className?: string;
}

export function RecoveryCodesPanel({ codes, className }: RecoveryCodesPanelProps) {
  const handleCopy = async () => {
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard API unavailable");
      }
      await navigator.clipboard.writeText(codes.join("\n"));
      toast.success("Códigos de recuperação copiados.");
    } catch {
      toast.error("Não foi possível copiar automaticamente. Selecione e copie os códigos acima.");
    }
  };

  const handleDownload = () => {
    const blob = new Blob(
      [
        "Suitee — Códigos de recuperação 2FA (uso único)\n\n",
        codes.join("\n"),
        "\n",
      ],
      { type: "text/plain;charset=utf-8" },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "suitee-codigos-recuperacao-2fa.txt";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className={clsx("space-y-3.5 min-w-0", className)}>
      <div className="grid grid-cols-2 gap-2.5 rounded-2xl border border-border bg-muted/40 p-3.5 sm:p-4">
        {codes.map((rc) => (
          <div
            key={rc}
            className="select-all rounded-lg border border-border bg-card px-3 py-2.5 text-center font-mono text-sm font-semibold tracking-wider tabular-nums text-foreground"
          >
            {rc}
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-2.5">
        <Button type="button" variant="outline" size="sm" onClick={() => void handleCopy()}>
          <Copy className="h-3.5 w-3.5" />
          Copiar códigos
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={handleDownload}>
          <Download className="h-3.5 w-3.5" />
          Baixar (.txt)
        </Button>
      </div>
    </div>
  );
}
