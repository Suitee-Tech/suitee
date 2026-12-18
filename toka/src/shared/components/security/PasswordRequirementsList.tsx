import { CheckCircle2, Circle } from "lucide-react";
import { clsx } from "clsx";

interface PasswordRequirementsListProps {
  password: string;
  className?: string;
}

const RULES = [
  { id: "len", label: "Pelo menos 8 caracteres", test: (v: string) => v.length >= 8 },
  { id: "upper", label: "Uma letra maiúscula", test: (v: string) => /[A-Z]/.test(v) },
  { id: "lower", label: "Uma letra minúscula", test: (v: string) => /[a-z]/.test(v) },
  { id: "digit", label: "Um número", test: (v: string) => /[0-9]/.test(v) },
  { id: "special", label: "Um caractere especial (!@#$...)", test: (v: string) => /[^A-Za-z0-9]/.test(v) },
];

export function PasswordRequirementsList({ password, className }: PasswordRequirementsListProps) {
  return (
    <ul
      aria-label="Requisitos de senha"
      className={clsx("grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs mt-2", className)}
    >
      {RULES.map((rule) => {
        const met = rule.test(password);
        return (
          <li
            key={rule.id}
            className={clsx(
              "flex items-center gap-1.5 transition-colors",
              met ? "text-status-ok font-medium" : "text-muted-foreground",
            )}
          >
            {met ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <Circle className="w-3.5 h-3.5 shrink-0" />}
            <span>{rule.label}</span>
          </li>
        );
      })}
    </ul>
  );
}
