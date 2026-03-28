import { AlertTriangle, RefreshCw, Home, Bug } from 'lucide-react';
import { clsx } from 'clsx';

interface ErrorFallbackProps {
  error?: Error;
  resetError?: () => void;
  variant?: 'page' | 'inline';
  className?: string;
}

export function ErrorFallback({ error, resetError, variant = 'page', className = '' }: ErrorFallbackProps) {
  if (variant === 'inline') {
    return (
      <div className={clsx(
        "bg-white rounded-2xl border border-rose-200 p-8 flex flex-col items-center justify-center text-center",
        className
      )}>
        <div className="w-12 h-12 rounded-full bg-rose-50 flex items-center justify-center mb-3 border border-rose-100">
          <AlertTriangle className="w-5 h-5 text-rose-400" strokeWidth={1.5} />
        </div>
        <h4 className="text-sm font-semibold text-slate-900 mb-1">Algo deu errado</h4>
        <p className="text-xs text-slate-500 max-w-xs mb-4">
          Nao foi possivel carregar este conteudo.
        </p>
        {resetError && (
          <button
            onClick={resetError}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-primary-600 bg-primary-50 hover:bg-primary-100 rounded-lg transition-colors"
          >
            <RefreshCw className="w-3 h-3" />
            Tentar novamente
          </button>
        )}
      </div>
    );
  }

  return (
    <div className={clsx("flex-1 flex items-center justify-center p-6 lg:p-8", className)}>
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-12 flex flex-col items-center justify-center text-center max-w-lg w-full">
        <div className="w-16 h-16 rounded-full bg-rose-50 flex items-center justify-center mb-4 border border-rose-100">
          <AlertTriangle className="w-8 h-8 text-rose-400" strokeWidth={1.5} />
        </div>
        <h3 className="text-lg font-semibold text-slate-900 mb-2">Algo deu errado</h3>
        <p className="text-sm text-slate-500 max-w-sm mb-6">
          Ocorreu um erro inesperado ao carregar esta pagina. Tente recarregar ou voltar para o inicio.
        </p>

        {error && (
          <details className="w-full mb-6 text-left">
            <summary className="text-xs font-medium text-slate-400 cursor-pointer hover:text-slate-600 transition-colors flex items-center gap-1.5">
              <Bug className="w-3 h-3" />
              Detalhes do erro
            </summary>
            <div className="mt-2 p-3 bg-slate-50 border border-slate-200 rounded-xl">
              <p className="text-xs font-mono text-slate-600 break-all whitespace-pre-wrap">
                {error.message}
              </p>
            </div>
          </details>
        )}

        <div className="flex items-center gap-3">
          {resetError && (
            <button
              onClick={resetError}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-white bg-primary-600 hover:bg-primary-700 rounded-xl transition-colors shadow-sm"
            >
              <RefreshCw className="w-4 h-4" />
              Tentar novamente
            </button>
          )}
          <a
            href="/"
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors"
          >
            <Home className="w-4 h-4" />
            Voltar ao inicio
          </a>
        </div>
      </div>
    </div>
  );
}
