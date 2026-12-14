import { useMemo, useState } from "react";
import { SuperDocEditor } from "@superdoc-dev/react";
import { AlertCircle, CheckCircle2 } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../../ui/dialog";
import { cn } from "../../ui/utils";
import {
  simulateTemplatePreview,
  type SimulationDealScenario,
} from "../../contracts/sampleContractPreview";
import { base64ToFile } from "../../utils/docx";
import {
  ensureSuperDocTheme,
  localizeSuperDocUi,
  SUPERDOC_DISPLAY_FONT,
  SUPERDOC_MEASUREMENT_UNIT,
  SUPERDOC_VIEWING_UI_CONFIG,
  SUPERDOC_ZOOM_CONFIG,
} from "./superdocConfig";

interface TemplateSimulationModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  templateBase64: string | null;
  templateName?: string;
}

const SCENARIO_OPTIONS: ReadonlyArray<{ id: SimulationDealScenario; label: string }> = [
  { id: "SALE", label: "Cenário: Venda" },
  { id: "RENT", label: "Cenário: Locação" },
];

export function TemplateSimulationModal({
  open,
  onOpenChange,
  templateBase64,
  templateName,
}: TemplateSimulationModalProps) {
  const [scenario, setScenario] = useState<SimulationDealScenario>("SALE");

  const simulation = useMemo(() => {
    if (!open || !templateBase64) return { result: null, error: null as string | null };
    try {
      const result = simulateTemplatePreview(templateBase64, scenario);
      return { result, error: null as string | null };
    } catch (err) {
      return {
        result: null,
        error:
          err instanceof Error
            ? err.message
            : "Não foi possível simular este modelo. Verifique as tags {{...}}.",
      };
    }
  }, [open, templateBase64, scenario]);

  const previewFile = useMemo(() => {
    if (!simulation.result?.filledBase64) return null;
    const baseName = (templateName || "simulacao").replace(/\.docx$/i, "");
    return base64ToFile(simulation.result.filledBase64, `${baseName}-simulacao.docx`);
  }, [simulation.result?.filledBase64, templateName]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[88vh] w-[94vw] max-w-5xl flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="flex flex-col gap-3 border-b border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <DialogTitle className="truncate text-base">
              Simulação de Contrato Preenchido
            </DialogTitle>
            <DialogDescription className="text-xs">
              Pré-visualização instantânea com dados fictícios para conferir variáveis, listas e semântica.
            </DialogDescription>
          </div>
          <div
            role="group"
            aria-label="Cenário de simulação"
            className="inline-flex shrink-0 rounded-lg border border-border bg-muted p-0.5 mr-6"
          >
            {SCENARIO_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => setScenario(option.id)}
                className={cn(
                  "rounded-md px-3 py-1 text-xs font-medium transition-colors",
                  scenario === option.id
                    ? "bg-card text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        </DialogHeader>

        {simulation.result && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/50 px-5 py-2 text-xs">
            <span className="inline-flex items-center gap-1.5 text-status-ok font-medium">
              <CheckCircle2 className="size-3.5 shrink-0" />
              {simulation.result.variableCount === 0
                ? "Nenhuma tag dinâmica encontrada neste documento."
                : `${simulation.result.variableCount} tag(s) simulada(s) em contexto de ${
                    scenario === "SALE" ? "Venda" : "Locação"
                  }.`}
            </span>
            {simulation.result.customKeys.length > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-status-warning/30 bg-status-warning-soft px-2.5 py-0.5 text-status-warning">
                <AlertCircle className="size-3.5 shrink-0" />
                Manual na Esteira: {simulation.result.customKeys.map((k) => `{{${k}}}`).join(", ")}
              </span>
            )}
          </div>
        )}

        <div data-superdoc-host="template-simulation" className="flex-1 min-h-0 overflow-hidden bg-muted">
          {simulation.error ? (
            <div className="flex h-full items-center justify-center p-6 text-center">
              <div className="max-w-md space-y-2 rounded-xl border border-destructive/30 bg-destructive/10 p-5 text-sm text-destructive">
                <p className="font-semibold">Erro ao renderizar simulação</p>
                <p className="text-xs opacity-90">{simulation.error}</p>
              </div>
            </div>
          ) : previewFile ? (
            <SuperDocEditor
              key={`${scenario}-${previewFile.size}`}
              document={previewFile}
              user={{ name: "Simulador", email: "simulador@suitee.com" }}
              isInternal={true}
              hideToolbar={true}
              documentMode="viewing"
              allowSelectionInViewMode={true}
              contained={true}
              measurementUnit={SUPERDOC_MEASUREMENT_UNIT}
              ui={SUPERDOC_VIEWING_UI_CONFIG}
              uiDisplayFallbackFont={SUPERDOC_DISPLAY_FONT}
              zoom={SUPERDOC_ZOOM_CONFIG}
              onReady={() => {
                void ensureSuperDocTheme();
                localizeSuperDocUi(document.querySelector<HTMLElement>('[data-superdoc-host="template-simulation"]'));
              }}
              className="h-full w-full"
            />
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
              Carregando simulação...
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
