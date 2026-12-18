import type { ReactNode } from "react";
import { Crown, RefreshCw } from "lucide-react";
import { Button } from "../ui/button";
import { useSubscriptionAccess } from "../context/SubscriptionAccessContext";
import { PlanActionButton } from "./subscription/PlanActionButton";
import { formatFeatureLabel, useCanManageSubscription } from "./subscription/planLabels";

export function RequirePlanFeature({ feature, children }: { feature: string; children: ReactNode }) {
  const { access, isLoading, error, refresh, hasFeature } = useSubscriptionAccess();
  const canManage = useCanManageSubscription();

  if (isLoading && !access) {
    return <div className="flex min-h-[40vh] items-center justify-center text-sm text-muted-foreground" role="status">Consultando seu plano…</div>;
  }
  if (!access?.access_control_enabled || hasFeature(feature)) return <>{children}</>;

  const expired = !access.entitled;
  const isCustomDomain = feature === "custom_domain";
  const featureName = formatFeatureLabel(feature);
  return (
    <section className="mx-auto my-12 max-w-2xl rounded-2xl border border-primary/25 bg-card p-8 text-center shadow-sm" aria-labelledby="plan-feature-title">
      <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary"><Crown className="size-6" /></div>
      <h1 id="plan-feature-title" className="mt-4 text-2xl font-semibold">
        {expired
          ? "Seu período gratuito ou assinatura encerrou"
          : isCustomDomain
            ? `${featureName} faz parte do plano Enterprise`
            : `${featureName} está disponível no plano Pro`}
      </h1>
      <p className="mx-auto mt-2 max-w-lg text-sm text-muted-foreground">
        {expired
          ? "Escolha uma assinatura em Assinatura & Consumo para continuar usando os recursos da plataforma. Seus dados continuam vinculados à sua conta."
          : isCustomDomain
            ? "O domínio próprio com certificado dedicado está disponível no plano Enterprise sob consulta. Sua vitrine permanece ativa no endereço .imoveis.suitee.com.br."
            : "O plano Pro amplia a capacidade da operação e inclui WhatsApp integrado, portais externos, SEO personalizado e remoção da marca Suitee no site, relatórios gerenciais e DRE, Suitee IA com OCR, assinatura eletrônica, portal do cliente e MCP."}
      </p>
      {error && <p className="mt-3 text-sm text-status-warning" role="status">{error}</p>}
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {canManage ? (
          <PlanActionButton>
            <Crown className="mr-2 size-4" />{expired ? "Escolher plano" : isCustomDomain ? "Conhecer Enterprise" : "Conhecer o Pro"}
          </PlanActionButton>
        ) : (
          <p className="text-xs text-muted-foreground">
            Peça ao administrador da sua imobiliária para atualizar o plano em Assinatura &amp; Consumo.
          </p>
        )}
        {error && <Button variant="outline" onClick={() => void refresh()}><RefreshCw className="mr-2 size-4" />Tentar novamente</Button>}
      </div>
    </section>
  );
}
