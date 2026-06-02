export { PrivacyPage } from "../../apps/portal/pages/PrivacyPage";
/**
 * PrivacyPage — renderiza o markdown da Política de Privacidade.
 * Issue #477. Rota acessível sem login (admin + portal cliente
 * compartilham o mesmo componente).
 *
 * Decisões:
 *   - fetch do markdown estático (toka/public/legal/...) em runtime.
 *     Alternativa seria importar via ?raw do Vite, mas isso prende
 *     a versão no bundle (precisa redeploy do frontend pra atualizar
 *     política). Fetch deixa hot-update.
 *   - react-markdown com remark-gfm pra tabelas (cláusula 5 de retenção).
 *   - Tipografia tailwind-prose pra leitura confortável.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { ArrowLeft, Loader2 } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { PRIVACY_POLICY_URL, CURRENT_TERMS_VERSION } from "../config/lgpd";

function PrivacyPageApp() {
  const [markdown, setMarkdown] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(PRIVACY_POLICY_URL)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.text();
      })
      .then((text) => {
        if (!cancelled) setMarkdown(text);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Erro ao carregar política");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-20 bg-card border-b border-border px-5 py-3 flex items-center gap-3">
        <Link
          to="/"
          className="p-2 -ml-2 text-muted-foreground hover:bg-muted rounded-lg transition-colors"
          aria-label="Voltar"
        >
          <ArrowLeft className="w-5 h-5" />
        </Link>
        <div>
          <h1 className="text-base font-bold text-foreground">Política de Privacidade</h1>
          <p className="text-[11px] text-muted-foreground">Versão {CURRENT_TERMS_VERSION}</p>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-5 py-8">
        {error ? (
          <div className="bg-status-critical-soft border border-status-critical/30 rounded-lg p-4 text-sm">
            <p className="font-bold text-status-critical">Não foi possível carregar a política.</p>
            <p className="text-muted-foreground mt-1">{error}</p>
            <p className="text-muted-foreground mt-2 text-xs">
              Tente recarregar a página ou escreva pra <span className="font-mono">privacidade@suitee.com.br</span>.
            </p>
          </div>
        ) : !markdown ? (
          <div className="flex items-center gap-2 text-muted-foreground">
            <Loader2 className="w-4 h-4 animate-spin" />
            Carregando...
          </div>
        ) : (
          <article className="prose prose-sm max-w-none prose-headings:text-foreground prose-p:text-foreground/90 prose-strong:text-foreground prose-li:text-foreground/90 prose-a:text-primary-600 hover:prose-a:text-primary-700 prose-table:text-sm">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{markdown}</ReactMarkdown>
          </article>
        )}
      </main>
    </div>
  );
}

void PrivacyPageApp;
