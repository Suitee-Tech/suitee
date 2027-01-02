import { CheckCircle2, Circle, ShieldCheck } from "lucide-react";
import { clsx } from "clsx";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Progress } from "../../ui/progress";
import type { GatewayReadiness } from "../../services/paymentGateway.service";

const CHECKLIST_ITEMS: Array<{
  key: string;
  label: string;
  hint: string;
  actionLabel: string;
  actionKind: "test" | "sandbox" | "edit";
}> = [
  {
    key: "connection_test",
    label: "Teste de conexão aprovado",
    hint: "Confirme que a chave de produção responde corretamente.",
    actionLabel: "Testar conexão",
    actionKind: "test",
  },
  {
    key: "webhook_secret",
    label: "Chave de segurança das notificações salva",
    hint: "Protegida com criptografia AES-256-GCM.",
    actionLabel: "Configurar",
    actionKind: "edit",
  },
  {
    key: "sandbox_cycle",
    label: "Ciclo completo em teste isolado",
    hint: "Confirme ao menos um pagamento no Laboratório de Testes.",
    actionLabel: "Abrir testes",
    actionKind: "sandbox",
  },
  {
    key: "idempotency_test",
    label: "Entrega duplicada testada",
    hint: "Confirme que reenvios não geram baixa dupla.",
    actionLabel: "Testar duplicidade",
    actionKind: "sandbox",
  },
  {
    key: "invalid_signature_test",
    label: "Bloqueio de notificações falsas testado",
    hint: "Confirme que assinaturas inválidas são recusadas.",
    actionLabel: "Testar bloqueio",
    actionKind: "sandbox",
  },
];

export function ProductionChecklistCard({
  readiness,
  lgpdAccepted,
  requiresIntlAck,
  intlAckAccepted,
  onTestConnection,
  onOpenSandbox,
  onOpenCompliance,
}: {
  readiness: GatewayReadiness;
  lgpdAccepted?: boolean;
  requiresIntlAck?: boolean;
  intlAckAccepted?: boolean;
  onTestConnection?: () => void;
  onOpenSandbox?: () => void;
  onOpenCompliance?: () => void;
}) {
  const missingSet = new Set(readiness.missing ?? []);
  const extraItems: Array<{ ok: boolean; label: string; hint: string; actionLabel: string }> = [];
  if (lgpdAccepted !== undefined) {
    extraItems.push({
      ok: lgpdAccepted,
      label: "Aditivo de proteção de dados (DPA/LGPD) aceito",
      hint: "Edite a configuração e confirme o aceite na etapa de Conformidade.",
      actionLabel: "Aceitar termo",
    });
  }
  if (requiresIntlAck) {
    extraItems.push({
      ok: Boolean(intlAckAccepted),
      label: "Ciência de transferência internacional (LGPD art. 33)",
      hint: "Obrigatório para provedores que processam dados fora do Brasil.",
      actionLabel: "Confirmar ciência",
    });
  }

  const totalCount = CHECKLIST_ITEMS.length + extraItems.length;
  const doneCount =
    CHECKLIST_ITEMS.filter((i) => !missingSet.has(i.key)).length +
    extraItems.filter((i) => i.ok).length;
  const allReady = doneCount === totalCount;
  const pct = Math.round((doneCount / totalCount) * 100);

  return (
    <Card className="p-4 space-y-3 border-border">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <ShieldCheck
            aria-hidden="true"
            className={clsx(
              "size-4 shrink-0",
              allReady ? "text-status-ok" : "text-status-warning",
            )}
          />
          <h4 className="text-sm font-semibold text-foreground">
            Checklist "Pronto para Produção"
          </h4>
        </div>
        <Badge variant={allReady ? "success" : "warning"}>
          {doneCount}/{totalCount} concluídos ({pct}%)
        </Badge>
      </div>

      <Progress
        value={pct}
        aria-label="Progresso de prontidão para produção"
        className="h-2 bg-muted border border-border"
      />

      <ul className="space-y-2">
        {CHECKLIST_ITEMS.map((item) => {
          const ok = !missingSet.has(item.key);
          const action =
            item.actionKind === "test"
              ? onTestConnection
              : item.actionKind === "sandbox"
                ? onOpenSandbox
                : onOpenCompliance;
          return (
            <li key={item.key} className="flex items-start justify-between gap-3 text-xs">
              <div className="flex items-start gap-2 min-w-0">
                {ok ? (
                  <CheckCircle2 aria-hidden="true" className="size-4 text-status-ok shrink-0 mt-0.5" />
                ) : (
                  <Circle aria-hidden="true" className="size-4 text-muted-foreground shrink-0 mt-0.5" />
                )}
                <div>
                  <p className={clsx("font-medium", ok ? "text-foreground" : "text-muted-foreground")}>
                    <span className="sr-only">{ok ? "Concluído: " : "Pendente: "}</span>
                    {item.label}
                  </p>
                  {!ok && <p className="text-muted-foreground">{item.hint}</p>}
                </div>
              </div>
              {!ok && action && (
                <Button variant="outline" size="sm" className="shrink-0 h-8 text-xs" onClick={action}>
                  {item.actionLabel}
                </Button>
              )}
            </li>
          );
        })}
        {extraItems.map((item) => (
          <li key={item.label} className="flex items-start justify-between gap-3 text-xs">
            <div className="flex items-start gap-2 min-w-0">
              {item.ok ? (
                <CheckCircle2 aria-hidden="true" className="size-4 text-status-ok shrink-0 mt-0.5" />
              ) : (
                <Circle aria-hidden="true" className="size-4 text-muted-foreground shrink-0 mt-0.5" />
              )}
              <div>
                <p className={clsx("font-medium", item.ok ? "text-foreground" : "text-muted-foreground")}>
                  <span className="sr-only">{item.ok ? "Concluído: " : "Pendente: "}</span>
                  {item.label}
                </p>
                {!item.ok && <p className="text-muted-foreground">{item.hint}</p>}
              </div>
            </div>
            {!item.ok && onOpenCompliance && (
              <Button variant="outline" size="sm" className="shrink-0 h-8 text-xs" onClick={onOpenCompliance}>
                {item.actionLabel}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
