import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, Check, CreditCard, Crown, ExternalLink, RefreshCw } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { usePermission } from "../permissions/usePermission";
import { useConfirmAction } from "../hooks/useConfirmAction";
import { Button } from "../ui/button";
import { platformSubscriptionService, safeSubscriptionURL, type PlatformPlan, type SubscriptionCycle, type SubscriptionSnapshot } from "../services/platformSubscription.service";

const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
const date = (value: string) => new Date(value).toLocaleDateString("pt-BR");
const statusLabel: Record<string, string> = {
  NONE: "Sem assinatura", PENDING: "Aguardando pagamento", ACTIVE: "Ativa",
  PAST_DUE: "Pagamento pendente", CANCELLED: "Renovação cancelada", EXPIRED: "Período encerrado",
};

export function Subscription() {
  const { user } = useAuth();
  const tenant = user?.current_company_id;
  const canManage = usePermission("settings:manage_general");
  const [snapshot, setSnapshot] = useState<SubscriptionSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [cycle, setCycle] = useState<SubscriptionCycle>("MONTHLY");
  const [notice, setNotice] = useState<string | null>(null);
  const generation = useRef(0);
  const activeTenant = useRef(tenant);
  activeTenant.current = tenant;
  const { confirmAction, confirmationDialog } = useConfirmAction();

  const load = useCallback(async () => {
    const request = ++generation.current;
    try {
      const result = await platformSubscriptionService.get();
      if (request !== generation.current) return;
      setSnapshot(result); setError(null);
    } catch {
      if (request === generation.current) setError("Não foi possível consultar a assinatura. Tente novamente.");
    } finally { if (request === generation.current) setLoading(false); }
  }, []);
  const invalidate = useCallback(() => { generation.current++; }, []);
  useEffect(() => {
    setSnapshot(null); setError(null); setNotice(null); setLoading(true);
    void load();
    return invalidate;
  }, [tenant, load, invalidate]);

  const pending = snapshot?.subscription.status === "PENDING";
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === "visible") void load(); };
    window.addEventListener("focus", refresh);
    const interval = pending ? window.setInterval(refresh, 10000) : undefined;
    return () => { window.removeEventListener("focus", refresh); window.clearInterval(interval); };
  }, [pending, load]);

  async function select(plan: PlatformPlan) {
    const operationTenant = tenant;
    if (activeTenant.current !== operationTenant) throw new Error("A imobiliária ativa mudou. Selecione o plano novamente.");
    setBusy(true); setError(null); setNotice(null);
    try {
      const result = await platformSubscriptionService.select(plan.tier, plan.cycle);
      if (activeTenant.current !== operationTenant) return;
      const checkoutURL = safeSubscriptionURL(result.checkout?.url);
      if (checkoutURL) { window.location.assign(checkoutURL); return; }
      setNotice(result.pending_change ? "Alteração agendada. O novo plano será aplicado na próxima renovação." : "Plano atualizado.");
      await load();
    } catch {
      if (activeTenant.current === operationTenant) setError("Não foi possível confirmar a operação. Atualize a assinatura para recuperar um checkout pendente antes de tentar novamente.");
      throw new Error("Falha ao confirmar a assinatura");
    } finally { setBusy(false); }
  }
  async function cancel() {
    const operationTenant = tenant;
    if (activeTenant.current !== operationTenant) throw new Error("A imobiliária ativa mudou. Confirme o cancelamento novamente.");
    setBusy(true);
    try {
      await platformSubscriptionService.cancel();
      if (activeTenant.current === operationTenant) { setNotice("Cancelamento confirmado."); await load(); }
    } finally { setBusy(false); }
  }

  const state = snapshot?.subscription;
  const paidPeriod = state?.paid_through && new Date(state.paid_through).getTime() > Date.now();
  const checkoutURL = safeSubscriptionURL(state?.checkout?.url);
  const plans = snapshot?.plans.filter(p => p.cycle === cycle || p.contact_only) ?? [];

  return (
    <div className="flex-1 overflow-auto bg-muted text-foreground">
      <div className="mx-auto max-w-7xl space-y-6 p-6 lg:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div><h1 className="text-3xl font-bold">Assinatura e Consumo</h1><p className="mt-1 text-muted-foreground">Gerencie seu plano, acompanhe o uso e consulte os pagamentos.</p></div>
          <Button variant="outline" onClick={() => void load()} disabled={busy || loading}><RefreshCw className="mr-2 h-4 w-4" />Atualizar</Button>
        </div>
        {snapshot?.dev_mode && <div className="rounded-lg border border-border bg-card p-4 text-sm">Ambiente beta: pagamentos de teste no sandbox do AbacatePay.</div>}
        {error && <div role="alert" className="flex items-center gap-2 rounded-lg border border-status-critical bg-status-critical-soft p-4 text-status-critical"><AlertCircle className="h-5 w-5" />{error}</div>}
        {notice && <div role="status" className="rounded-lg border border-border bg-card p-4">{notice}</div>}
        {loading && <p role="status">Carregando assinatura…</p>}
        {snapshot && state && <>
          {!snapshot.enabled && <div role="alert" className="rounded-lg border border-border bg-card p-4">Pagamentos de assinatura indisponíveis neste ambiente. Consulte o suporte.</div>}
          <section className="rounded-xl border border-border bg-card p-6 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="flex items-center gap-2 text-lg font-semibold"><Crown className="h-5 w-5 text-primary" />Plano Atual: {state.plan?.name ?? "Nenhum"}</h2>
                <p className="mt-2 text-muted-foreground">{statusLabel[state.status] ?? "A apurar"}</p>
                {state.plan && <p className="mt-2">{money(state.plan.amount_cents)} / {state.plan.cycle === "ANNUALLY" ? "ano" : "mês"}</p>}
                {state.paid_through && <p className="mt-2 text-sm">{state.status === "CANCELLED" ? "Período pago até" : "Próxima renovação prevista"}: {date(state.paid_through)}</p>}
                {state.status === "PAST_DUE" && <p className="mt-2 text-status-critical">A cobrança falhou. O AbacatePay fará novas tentativas de pagamento.</p>}
                {state.status === "ACTIVE" && !paidPeriod && <p className="mt-2 text-status-critical">Aguardando confirmação da renovação. Atualize para consultar o pagamento.</p>}
                {state.pending_change && <p className="mt-2 text-sm">{state.pending_change.id ? "Próximo plano" : "Alteração aguardando confirmação"}: {state.pending_change.plan.name} — {money(state.pending_change.plan.amount_cents)} / {state.pending_change.plan.cycle === "ANNUALLY" ? "ano" : "mês"}.</p>}
              </div>
              {canManage && snapshot.enabled && (state.subscription_id && state.status !== "CANCELLED" || state.checkout) && <Button variant="outline" disabled={busy} onClick={() => confirmAction(
                state.subscription_id ? `As cobranças futuras serão interrompidas. O período já pago permanece até ${state.paid_through ? date(state.paid_through) : "a data confirmada pelo provedor"}. Para voltar a assinar, será necessário um novo checkout após esse período.` : "O checkout pendente será encerrado e não poderá mais ser pago.", cancel,
                { title: state.subscription_id ? "Cancelar renovação" : "Encerrar checkout", confirmLabel: "Confirmar cancelamento", variant: "danger" },
              )}>{state.subscription_id ? "Cancelar renovação" : "Encerrar checkout"}</Button>}
            </div>
            {state.checkout && <div className="mt-4 rounded-lg bg-muted p-4">
              <p>Plano solicitado: {state.checkout.plan.name} — {money(state.checkout.plan.amount_cents)} / {state.checkout.plan.cycle === "ANNUALLY" ? "ano" : "mês"}.</p>
              <p className="mt-1 text-sm text-muted-foreground">A assinatura será ativada após a confirmação do pagamento.</p>
              {checkoutURL && canManage ? <a href={checkoutURL} className="mt-3 inline-flex items-center gap-2 font-medium text-primary">Continuar pagamento no AbacatePay<ExternalLink className="h-4 w-4" /></a> : <p className="mt-2 text-sm">Checkout em processamento. Clique em Atualizar para consultar a confirmação.</p>}
            </div>}
            {state.plan && <div className="mt-6 grid gap-4 md:grid-cols-3">
              {([
                ["Leads cadastrados", snapshot.usage.leads, state.plan.limits.leads],
                ["Imóveis cadastrados", snapshot.usage.properties, state.plan.limits.properties],
                ["Usuários da equipe", snapshot.usage.users, state.plan.limits.users],
              ] as const).map(([label, count, limit]) => <div key={label} className="rounded-lg border border-border p-4"><p className="text-sm text-muted-foreground">{label}</p><p className="mt-1 text-xl font-semibold">{count} / {limit || "Ilimitado"}</p>{limit > 0 && count >= limit && <p className="mt-2 text-sm text-status-critical">Limite do plano atingido.</p>}</div>)}
            </div>}
          </section>
          <section>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-semibold">Planos Disponíveis</h2><div className="flex gap-2"><Button variant={cycle === "MONTHLY" ? "default" : "outline"} onClick={() => setCycle("MONTHLY")}>Mensal</Button><Button variant={cycle === "ANNUALLY" ? "default" : "outline"} onClick={() => setCycle("ANNUALLY")}>Anual — 20% de desconto</Button></div></div>
            <div className="grid gap-5 lg:grid-cols-3">
              {plans.map(plan => {
                const current = state.plan?.tier === plan.tier && state.plan?.cycle === plan.cycle && state.status === "ACTIVE";
                const exceeds = snapshot.usage.leads > plan.limits.leads || snapshot.usage.properties > plan.limits.properties || snapshot.usage.users > plan.limits.users;
                const blocked = exceeds || !!state.subscription_id && (state.status === "PAST_DUE" || state.status === "CANCELLED" && !!paidPeriod);
                return <article key={plan.tier} className="flex flex-col rounded-xl border border-border bg-card p-6 shadow-sm">
                  <h3 className="text-xl font-bold">{plan.name}</h3><p className="mt-2 text-sm text-muted-foreground">{plan.description}</p>
                  <p className="my-5 text-3xl font-bold">{plan.contact_only ? "Sob consulta" : money(plan.amount_cents)}{!plan.contact_only && <span className="text-sm font-normal"> / {plan.cycle === "ANNUALLY" ? "ano" : "mês"}</span>}</p>
                  {plan.cycle === "ANNUALLY" && <p className="mb-3 text-sm text-muted-foreground">Cobrança anual única; equivalente a {money(plan.amount_cents / 12)}/mês.</p>}
                  {!plan.contact_only && <p className="mb-5 flex items-center gap-2 text-sm"><Check className="h-4 w-4 text-primary" />Até {plan.limits.users} usuários, {plan.limits.leads} leads e {plan.limits.properties} imóveis.</p>}
                  {plan.contact_only ? <p className="mt-auto text-sm text-muted-foreground">Solicite uma proposta pelo suporte da plataforma.</p> : canManage ? <>
                    <Button className="mt-auto" disabled={busy || !snapshot.enabled || current && !state.pending_change || blocked || !!state.checkout && (state.checkout.plan.tier !== plan.tier || state.checkout.plan.cycle !== plan.cycle)} onClick={() => confirmAction(
                      state.status === "ACTIVE" ? `O plano ${plan.name} será cobrado por ${money(plan.amount_cents)} a cada ${plan.cycle === "ANNUALLY" ? "ano" : "mês"}, a partir da próxima renovação. O plano atual permanece até lá.` : `Você será direcionado ao AbacatePay para pagar ${money(plan.amount_cents)} a cada ${plan.cycle === "ANNUALLY" ? "ano" : "mês"}. A ativação depende da confirmação do pagamento.`,
                      () => select(plan), { title: "Confirmar plano e cobrança", confirmLabel: state.status === "ACTIVE" ? "Agendar alteração" : "Ir para pagamento" },
                    )}>{current && !state.pending_change ? "Seu plano atual" : state.status === "ACTIVE" ? "Alterar na renovação" : "Assinar com AbacatePay"}</Button>
                    {blocked && <p className="mt-2 text-sm text-muted-foreground">{exceeds ? "Reduza o uso antes de mudar para este plano." : "Aguarde o fim do período pago ou regularize a assinatura."}</p>}
                  </> : <p className="mt-auto text-sm text-muted-foreground">O administrador pode gerenciar a assinatura.</p>}
                </article>;
              })}
            </div>
          </section>
          <section className="rounded-xl border border-border bg-card p-6 shadow-sm">
            <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold"><CreditCard className="h-5 w-5" />Histórico de Pagamentos</h2>
            {snapshot.payments.length === 0 ? <p className="text-muted-foreground">Nenhum pagamento confirmado.</p> : <div className="overflow-x-auto"><table className="w-full text-left text-sm"><caption className="sr-only">Últimos 100 pagamentos confirmados da assinatura</caption><thead><tr className="border-b border-border"><th className="p-3">Pagamento</th><th className="p-3">Data</th><th className="p-3">Valor</th><th className="p-3">Comprovante</th></tr></thead><tbody>{snapshot.payments.map(payment => <tr key={payment.id} className="border-b border-border"><td className="p-3">{payment.id}</td><td className="p-3">{date(payment.paid_at)}</td><td className="p-3">{money(payment.amount_cents)}</td><td className="p-3">{safeSubscriptionURL(payment.receipt_url) ? <a href={safeSubscriptionURL(payment.receipt_url)!} target="_blank" rel="noopener noreferrer" className="text-primary">Ver comprovante</a> : "Indisponível"}</td></tr>)}</tbody></table><p className="mt-3 text-xs text-muted-foreground">Últimos 100 pagamentos confirmados.</p></div>}
          </section>
        </>}
      </div>
      {confirmationDialog}
    </div>
  );
}
