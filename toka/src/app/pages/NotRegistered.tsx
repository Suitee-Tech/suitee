import { useEffect } from "react";
import { Link } from "react-router";

/**
 * Exibida quando o usuário acessa rotas de auto-cadastro (/signup, /cadastro,
 * /register) que não existem neste sistema. O acesso é feito exclusivamente
 * por convite — este componente orienta o usuário sem deixá-lo num 404 seco.
 */
export function NotRegistered() {
  useEffect(() => {
    document.title = "Acesso por convite · suitee";
    return () => { document.title = "suitee"; };
  }, []);
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background p-8 text-center">
      <div className="max-w-sm space-y-4">
        <h1 className="text-2xl font-semibold text-foreground">
          Acesso por convite
        </h1>
        <p className="text-muted-foreground">
          O cadastro nesta plataforma é feito exclusivamente por convite. Fale
          com seu gestor ou verifique seu e-mail para encontrar o link de
          convite.
        </p>
        <Link
          to="/login"
          className="inline-flex items-center justify-center rounded-md bg-primary px-6 py-2 text-sm font-medium text-primary-foreground shadow transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Ir para Login
        </Link>
      </div>
    </div>
  );
}
