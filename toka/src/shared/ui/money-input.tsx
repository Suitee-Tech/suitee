import * as React from "react";

import { formatMoneyBR } from "../utils/format";

export interface MoneyInputProps
  extends Omit<React.ComponentProps<"input">, "value" | "onChange" | "type" | "inputMode"> {
  /** Valor em reais (ex.: 1234.56). `undefined` = campo vazio (mostra o placeholder). */
  value: number | undefined;
  /** Recebe o valor em reais, ou `undefined` quando o campo é esvaziado. */
  onChange: (value: number | undefined) => void;
  /** 2 = centavos (default); 0 = reais inteiros (preço/valor de negócio). */
  fractionDigits?: 0 | 2;
  /** Prefixa "R$" dentro do campo. Default `false` (labels já costumam dizer "(R$)"). */
  withSymbol?: boolean;
}

/**
 * Input de valor monetário com máscara de centavos (preenchimento da direita p/ esquerda).
 *
 * Controlado e stateless: renderiza puramente a partir de `value`, sem estado interno
 * nem `useEffect`. Cada tecla alimenta um acumulador inteiro (centavos quando
 * `fractionDigits=2`, reais quando `0`); o display é recomputado a partir do número,
 * então o cursor cai naturalmente no fim e nunca "briga" com o usuário — eliminando o
 * bug de perda de foco/cursor da reformatação eager a cada tecla.
 *
 * Digitar 1·5·0·0·0·0 → "1.500,00". Backspace remove o último dígito. Vazio → `undefined`.
 */
export const MoneyInput = React.forwardRef<HTMLInputElement, MoneyInputProps>(
  ({ value, onChange, fractionDigits = 2, withSymbol = false, ...props }, ref) => {
    const display =
      value == null || !Number.isFinite(value)
        ? "" // vazio -> mostra placeholder (distingue "em branco" de zero)
        : formatMoneyBR(value, { withSymbol, fractionDigits });

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      // Extrai só os dígitos: descarta "R$", pontos de milhar, vírgula e o NBSP do Intl.
      const digits = e.target.value.replace(/\D/g, "");
      if (digits === "") {
        onChange(undefined);
        return;
      }
      // Acumulador inteiro (cap defensivo p/ não estourar Number.MAX_SAFE_INTEGER).
      const intVal = Number.parseInt(digits.slice(0, 15), 10);
      onChange(fractionDigits === 2 ? intVal / 100 : intVal);
    };

    return (
      <input
        ref={ref}
        type="text"
        inputMode="numeric"
        value={display}
        onChange={handleChange}
        {...props}
      />
    );
  },
);

MoneyInput.displayName = "MoneyInput";
