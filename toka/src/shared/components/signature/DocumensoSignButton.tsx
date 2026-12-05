import { ExternalLink, PenLine } from "lucide-react";
import { safeExternalUrl } from "../../utils/sanitizeHtmlUrl";

export type DocumensoSignButtonProps = {
  signingURL: string;
  onSigned?: () => void;
  className?: string;
};

/**
 * DocumensoSignButton — botão que abre o link de assinatura do Documenso.
 *
 * Diferente do ClicksignWidget (embed inline), o Documenso direciona o
 * signatário para uma URL externa. Abrimos em nova aba para não perder o
 * contexto do portal; após retornar, o usuário pode clicar em "Já assinei"
 * para forçar um refresh do status.
 *
 * Padrão visual: botão primário largo com ícone de caneta, igual ao estilo
 * dos botões de ação do Portal (w-full min-h-11 inline-flex rounded-xl).
 */
export function DocumensoSignButton({ signingURL, onSigned, className }: DocumensoSignButtonProps) {
  const safeSigningUrl = safeExternalUrl(signingURL, { allowRelative: false });
  return (
    <div className={className ?? "space-y-3"}>
      {safeSigningUrl && (
        <a
          href={safeSigningUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="w-full min-h-11 inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-primary text-primary-foreground font-bold text-sm rounded-xl hover:bg-primary/90 transition-colors"
        >
          <PenLine className="w-4 h-4 shrink-0" />
          Assinar documento
          <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-70" />
        </a>
      )}
      {onSigned && (
        <button
          type="button"
          onClick={onSigned}
          className="w-full min-h-9 inline-flex items-center justify-center gap-2 px-4 py-2 bg-card border border-border text-foreground font-medium text-xs rounded-xl hover:bg-muted transition-colors"
        >
          Já assinei — atualizar status
        </button>
      )}
      <p className="text-xs text-muted-foreground text-center">
        Você será redirecionado para a plataforma de assinatura segura.
      </p>
    </div>
  );
}
