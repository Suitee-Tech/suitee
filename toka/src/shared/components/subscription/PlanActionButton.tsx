import type { ComponentProps } from "react";
import { useInRouterContext, useNavigate } from "react-router";
import { Button } from "../../ui/button";
import { cn } from "../../ui/utils";

type ButtonProps = ComponentProps<typeof Button>;

function RouterButton({
  to,
  onAfterNavigate,
  children,
  ...props
}: ButtonProps & { to: string; onAfterNavigate?: () => void }) {
  const navigate = useNavigate();
  return (
    <Button
      {...props}
      onClick={(e) => {
        props.onClick?.(e);
        onAfterNavigate?.();
        navigate(to);
      }}
    >
      {children}
    </Button>
  );
}

/**
 * Botão/link que navega via React Router quando montado sob `<Router>`, ou
 * degrada para `<a>` em testes isolados sem violar as Rules of Hooks.
 */
export function PlanActionButton({
  to = "/assinatura",
  onAfterNavigate,
  children,
  className,
  ...props
}: ButtonProps & { to?: string; onAfterNavigate?: () => void }) {
  const inRouter = useInRouterContext();
  if (inRouter) {
    return (
      <RouterButton to={to} onAfterNavigate={onAfterNavigate} className={className} {...props}>
        {children}
      </RouterButton>
    );
  }
  return (
    <Button {...props} className={cn(className)} asChild>
      <a href={to} onClick={() => onAfterNavigate?.()}>
        {children}
      </a>
    </Button>
  );
}
