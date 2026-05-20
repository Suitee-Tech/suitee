/**
 * TermsAcceptanceModal — força aceite da Política de Privacidade
 * quando o usuário ainda não aceitou a versão atual. Issue #477,
 * LGPD Art. 8 (consentimento informado e específico).
 *
 * Lógica:
 *   1. Componente monta-se globalmente (em Layout e PortalLayout).
 *   2. Ao montar, faz GET /settings/preferences para ler
 *      consent.terms_version atual.
 *   3. Se diferente de CURRENT_TERMS_VERSION → abre modal
 *      bloqueante (sem botão fechar; só aceitar ou logout).
 *   4. Clicou "Aceitar" → PATCH /settings/preferences com
 *      consent.terms_version: CURRENT_TERMS_VERSION → backend grava
 *      timestamp + audit "user.consent_changed" (já implementado em #478).
 *   5. Modal fecha.
 *
 * Por que bloqueante em vez de banner?
 *   - LGPD Art. 8 §1º: o consentimento deve ser informado e específico.
 *     Um banner descartável (dismiss sem aceitar) seria implícito —
 *     contrário ao princípio.
 *   - Aceite explícito + timestamp = trilha probatória (Art. 8 §1º).
 *   - Usuário pode sair via logout se discordar; está alinhado com
 *     o direito de não consentir.
 *
 * Por que GET pra ver versão em vez de pegar do contexto?
 *   - Diferentes apps (admin, portal) carregam UserPreferences em
 *     momentos diferentes; centralizar no modal evita race onde
 *     ele monta antes do contexto sincronizar.
 *   - Custo é 1 GET na primeira carga — barato.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { Loader2, Shield, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "./ui/dialog";
import { Button } from "./ui/button";
import { settingsService, type UserConsent } from "../services/settings.service";
import { CURRENT_TERMS_VERSION, TERMS_SUMMARY } from "../config/lgpd";

interface TermsAcceptanceModalProps {
  /**
   * Path do link "Ler política completa" no rodapé do modal.
   * Admin usa "/privacy"; portal cliente usa "/portal/privacy".
   */
  policyPath: string;
  /**
   * Callback opcional pro logout — chamado se o usuário fechar o
   * modal sem aceitar (Esc / clique fora não fecham, mas o componente
   * expõe um botão "Sair sem aceitar" como escape válido).
   */
  onLogout?: () => void | Promise<void>;
}

export function TermsAcceptanceModal({ policyPath, onLogout }: TermsAcceptanceModalProps) {
  const [needsAccept, setNeedsAccept] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    settingsService
      .getPreferences()
      .then((prefs) => {
        if (cancelled) return;
        const accepted = prefs.consent?.terms_version ?? "";
        if (accepted !== CURRENT_TERMS_VERSION) {
          setNeedsAccept(true);
        }
      })
      .catch(() => {
        // Falha de rede: NÃO abre o modal — pior ferir o fluxo do
        // usuário com problema da nossa rede. Backend já bloqueia ações
        // sensíveis se ele não tiver consent. Próxima carga tenta de novo.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleAccept = async () => {
    setSubmitting(true);
    try {
      const consent: Partial<UserConsent> = {
        terms_version: CURRENT_TERMS_VERSION,
      };
      await settingsService.patchPreferences({ consent: consent as UserConsent });
      setNeedsAccept(false);
      toast.success("Política aceita. Obrigado.");
    } catch {
      toast.error("Não foi possível registrar o aceite. Tente novamente.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    if (onLogout) await onLogout();
  };

  // Modal bloqueante — sem onOpenChange permitindo fechar. Esc/clique
  // fora são interceptados pelo Radix automaticamente quando o
  // DialogContent não chama setOpen(false).
  return (
    <Dialog open={needsAccept}>
      <DialogContent
        className="max-w-md"
        onPointerDownOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-primary-600" />
            Atualização da nossa Política de Privacidade
          </DialogTitle>
          <DialogDescription>
            Atualizamos como tratamos seus dados. Para continuar usando a Suitee, leia o resumo
            abaixo e aceite a nova versão.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="bg-muted/40 rounded-xl p-3">
            <p className="text-xs font-bold text-foreground uppercase tracking-wider mb-2">
              Resumo (TL;DR)
            </p>
            <ul className="space-y-1.5">
              {TERMS_SUMMARY.map((line) => (
                <li key={line} className="text-sm text-foreground/90 flex gap-2">
                  <span className="text-primary-600">•</span>
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </div>

          <Link
            to={policyPath}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-sm text-primary-600 hover:text-primary-700"
          >
            Ler política completa
            <ExternalLink className="w-3.5 h-3.5" />
          </Link>

          <p className="text-[11px] text-muted-foreground border-t border-border pt-3">
            Ao clicar em <span className="font-bold">"Li e concordo"</span>, você confirma que leu
            esta política (versão {CURRENT_TERMS_VERSION}) e aceita as condições. Pode ser revogado
            a qualquer momento via Meu Perfil → Excluir minha conta.
          </p>
        </div>

        <DialogFooter className="flex flex-col sm:flex-row gap-2">
          {onLogout && (
            <Button variant="outline" onClick={handleLogout} disabled={submitting}>
              Sair sem aceitar
            </Button>
          )}
          <Button onClick={handleAccept} disabled={submitting}>
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : "Li e concordo"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
