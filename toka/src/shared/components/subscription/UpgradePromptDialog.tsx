import { useEffect, useState } from "react";
import { AlertTriangle, ArrowUpRight, Crown, Lock, Sparkles } from "lucide-react";
import { useNavigate } from "react-router";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../ui/dialog";
import { PLAN_DENIED_EVENT, type PlanDeniedDetail } from "../../services/planDenied";
import { formatFeatureLabel, formatResourceLabel, useCanManageSubscription } from "./planLabels";

/**
 * Modal global escutando respostas 402/403 de plano e cota emitidas pelo gateway
 * ou pelos serviços de domínio, substituindo erros genéricos por orientação
 * clara de assinatura ou upgrade.
 */
export function UpgradePromptDialog() {
  const [detail, setDetail] = useState<PlanDeniedDetail | null>(null);
  const navigate = useNavigate();
  const canManage = useCanManageSubscription();

  useEffect(() => {
    const onPlanDenied = (event: Event) => {
      const custom = event as CustomEvent<PlanDeniedDetail>;
      if (custom.detail) {
        setDetail(custom.detail);
      }
    };
    window.addEventListener(PLAN_DENIED_EVENT, onPlanDenied);
    return () => window.removeEventListener(PLAN_DENIED_EVENT, onPlanDenied);
  }, []);

  if (!detail) return null;

  const isExpired = detail.code === "plan_required";
  const isLimit = detail.code === "plan_limit_reached";
  const isCustomDomain = detail.feature === "custom_domain";
  const resourceCopy = formatResourceLabel(detail.resource);
  const featureLabel = formatFeatureLabel(detail.feature);

  const title = isExpired
    ? "Período de acesso ou assinatura encerrado"
    : isLimit
      ? `Limite de ${resourceCopy.plural} do seu plano atingido`
      : isCustomDomain
        ? "Domínio próprio disponível no plano Enterprise"
        : "Recurso disponível no plano Pro";

  const goToSubscription = () => {
    const target = detail.upgrade_url || "/assinatura";
    setDetail(null);
    navigate(target);
  };

  return (
    <Dialog open={Boolean(detail)} onOpenChange={(open) => { if (!open) setDetail(null); }}>
      <DialogContent className="max-w-lg" data-testid="upgrade-prompt-dialog">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <Badge variant={isExpired ? "critical" : "warning"}>
              {isExpired ? (
                <>
                  <Lock className="size-3" />
                  Assinatura necessária
                </>
              ) : isLimit ? (
                <>
                  <AlertTriangle className="size-3" />
                  Capacidade máxima
                </>
              ) : (
                <>
                  <Crown className="size-3" />
                  {isCustomDomain ? "Plano Enterprise" : "Plano Pro"}
                </>
              )}
            </Badge>
          </div>
          <DialogTitle className="mt-2">{title}</DialogTitle>
          <DialogDescription>{detail.message}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3 rounded-xl border border-border/70 bg-muted/35 p-4 text-sm">
          {isLimit && typeof detail.limit === "number" && detail.limit > 0 && (
            <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-2">
              <span className="text-muted-foreground">Consumo atual de {resourceCopy.plural}</span>
              <span className="font-semibold tabular-nums">
                {(detail.used ?? detail.limit).toLocaleString("pt-BR")} / {detail.limit.toLocaleString("pt-BR")}
              </span>
            </div>
          )}

          {!isLimit && detail.feature && detail.feature !== "subscription" && (
            <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-2">
              <span className="text-muted-foreground">Recurso solicitado</span>
              <span className="font-medium text-foreground">{featureLabel}</span>
            </div>
          )}

          <div className="flex items-start gap-2.5 text-muted-foreground">
            <Sparkles className="mt-0.5 size-4 shrink-0 text-primary" />
            {isExpired ? (
              <p>
                Escolha entre o plano <strong className="text-foreground">Starter</strong> e o{" "}
                <strong className="text-foreground">Pro</strong> na área de assinatura. No pagamento anual você
                garante <strong className="text-foreground">20% de desconto</strong> e todos os dados continuam
                preservados.
              </p>
            ) : isCustomDomain ? (
              <p>
                O domínio próprio com certificado dedicado faz parte do plano{" "}
                <strong className="text-foreground">Enterprise</strong> sob consulta. Seu site segue funcionando
                normalmente no subdomínio <strong className="text-foreground">.imoveis.suitee.com.br</strong>.
              </p>
            ) : (
              <p>
                O <strong className="text-foreground">plano Pro</strong> amplia a capacidade da equipe (1.000 leads,
                3.000 imóveis e 20 membros) e libera WhatsApp integrado, portais externos, site sem marca
                d&apos;água com SEO personalizado, Portal do Cliente, Assinatura Eletrônica, Relatórios/DRE, Suitee IA
                com OCR e MCP.
              </p>
            )}
          </div>
        </div>

        {!canManage && (
          <p className="rounded-lg border border-status-info/25 bg-status-info-soft/40 px-3 py-2 text-xs text-muted-foreground">
            Apenas administradores da imobiliária podem contratar ou alterar o plano em{" "}
            <strong className="text-foreground">Assinatura &amp; Consumo</strong>. Solicite a atualização ao responsável
            pela conta.
          </p>
        )}

        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={() => setDetail(null)}>
            {canManage ? "Agora não" : "Entendi"}
          </Button>
          {canManage && (
            <Button onClick={goToSubscription}>
              <Crown className="mr-1.5 size-4" />
              {isExpired ? "Escolher plano" : "Conhecer planos"}
              <ArrowUpRight className="ml-1 size-4" />
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
