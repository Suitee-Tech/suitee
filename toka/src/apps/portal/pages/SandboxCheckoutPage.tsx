import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { AlertTriangle, CheckCircle2, Clock, Loader2, RotateCcw, XCircle } from "lucide-react";
import { ConfirmDialog } from "../../../shared/components/ConfirmDialog";
import { Badge } from "../../../shared/ui/badge";
import { Button } from "../../../shared/ui/button";
import { Card } from "../../../shared/ui/card";
import {
  fetchSandboxCheckout,
  simulateSandboxCheckout,
  type SandboxCheckoutSummary,
} from "../../../shared/services/paymentGateway.service";

function fmtBRL(cents: number) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
}

function readFragmentToken(): string {
  const hash = window.location.hash.replace(/^#/, "");
  const params = new URLSearchParams(hash);
  return params.get("token")?.trim() ?? "";
}

export function SandboxCheckoutPage() {
  const { chargeId = "" } = useParams();
  const [token] = useState<string>(() => readFragmentToken());
  const [summary, setSummary] = useState<SandboxCheckoutSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [method, setMethod] = useState<"PIX" | "BOLETO" | "CARD">("PIX");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [confirmRefundOpen, setConfirmRefundOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    const prevTitle = document.title;
    document.title = "Checkout de Simulação · suitee";
    return () => {
      document.title = prevTitle;
    };
  }, []);

  useEffect(() => {
    if (!chargeId || !token) {
      setError("Link de simulação inválido ou sem token no fragmento (#token=...).");
      setLoading(false);
      return;
    }
    fetchSandboxCheckout(chargeId, token)
      .then((res) => {
        setSummary(res);
        setError(null);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Não foi possível carregar o checkout simulado.");
      })
      .finally(() => setLoading(false));
  }, [chargeId, token]);

  const runAction = async (action: "confirm" | "delay" | "fail" | "refund") => {
    if (!chargeId || !token) return;
    setBusyAction(action);
    setFeedback(null);
    try {
      const res = await simulateSandboxCheckout(
        chargeId,
        token,
        action,
        method,
        action === "delay" ? 3000 : undefined,
      );
      setFeedback({
        ok: res.passed,
        message: res.passed
          ? `Ação "${action}" concluída (HTTP ${res.http_status}).`
          : `Ação "${action}" retornou HTTP ${res.http_status}.`,
      });
      const updated = await fetchSandboxCheckout(chargeId, token).catch(() => null);
      if (updated) setSummary(updated);
    } catch (err: unknown) {
      setFeedback({
        ok: false,
        message: err instanceof Error ? err.message : "Falha ao executar simulação.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const isPaid = summary?.status?.toUpperCase() === "PAID";

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <div className="w-full bg-status-warning-soft border-b border-status-warning/30 px-4 py-2.5 text-center text-xs font-semibold text-status-warning flex items-center justify-center gap-2">
        <AlertTriangle className="size-4 shrink-0" />
        AMBIENTE DE SIMULAÇÃO — SEM VALOR FINANCEIRO
      </div>

      <main className="flex-1 flex flex-col items-center justify-center gap-4 p-4">
        <Card className="w-full max-w-md p-6 space-y-5 border-border">
          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Carregando cobrança simulada…
            </div>
          ) : error || !summary ? (
            <div className="py-6 text-center space-y-2">
              <XCircle className="size-8 mx-auto text-status-critical" />
              <p className="text-sm font-medium text-foreground">Checkout indisponível</p>
              <p className="text-xs text-muted-foreground">{error}</p>
            </div>
          ) : (
            <>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <p className="text-xs uppercase font-medium text-muted-foreground">
                    Provedor: {summary.provider}
                  </p>
                  <Badge variant={isPaid ? "success" : "neutral"}>
                    {isPaid ? "PAGA (SANDBOX)" : summary.status}
                  </Badge>
                </div>
                <h1 className="text-lg font-semibold text-foreground">{summary.description}</h1>
                <p className="text-2xl font-bold text-foreground font-mono">
                  {fmtBRL(summary.amount_cents)}
                </p>
              </div>

              <div className="space-y-2">
                <span className="text-xs font-medium text-foreground">Método simulado</span>
                <div className="grid grid-cols-3 gap-2">
                  {(["PIX", "BOLETO", "CARD"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMethod(m)}
                      className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
                        method === m
                          ? "border-primary bg-primary-50 text-primary-700"
                          : "border-border bg-card text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {m === "CARD" ? "Cartão" : m}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <Button
                  className="w-full"
                  disabled={Boolean(busyAction) || isPaid}
                  onClick={() => runAction("confirm")}
                >
                  {busyAction === "confirm" ? (
                    <Loader2 className="size-4 mr-1.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="size-4 mr-1.5" />
                  )}
                  {isPaid ? "Cobrança já confirmada" : "Confirmar pagamento"}
                </Button>
                <Button
                  variant="outline"
                  className="w-full"
                  disabled={Boolean(busyAction) || isPaid}
                  onClick={() => runAction("delay")}
                >
                  <Clock className="size-4 mr-1.5" />
                  Simular atraso (3s)
                </Button>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant="outline"
                    disabled={Boolean(busyAction) || isPaid}
                    onClick={() => runAction("fail")}
                  >
                    <XCircle className="size-4 mr-1.5" />
                    Simular falha
                  </Button>
                  <Button
                    variant="outline"
                    disabled={Boolean(busyAction)}
                    onClick={() => setConfirmRefundOpen(true)}
                  >
                    <RotateCcw className="size-4 mr-1.5" />
                    Simular estorno
                  </Button>
                </div>
              </div>

              {feedback && (
                <div
                  role="status"
                  className={`p-3 rounded-lg text-xs font-medium ${
                    feedback.ok
                      ? "bg-status-ok-soft text-status-ok"
                      : "bg-status-critical-soft text-status-critical"
                  }`}
                >
                  {feedback.message}
                </div>
              )}
            </>
          )}
        </Card>
        <p className="text-xs text-muted-foreground">suitee · Checkout de Simulação isolado</p>
      </main>

      <ConfirmDialog
        open={confirmRefundOpen}
        variant="warning"
        title="Simular estorno?"
        description="Envia um evento sintético de estorno/chargeback para o webhook sandbox (sem movimentar dinheiro real)."
        confirmLabel="Simular estorno"
        onCancel={() => setConfirmRefundOpen(false)}
        onConfirm={async () => {
          setConfirmRefundOpen(false);
          await runAction("refund");
        }}
      />
    </div>
  );
}
