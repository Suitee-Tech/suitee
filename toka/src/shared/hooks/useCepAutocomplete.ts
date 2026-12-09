import { useCallback, useRef, useState } from "react";
import type { FieldPath, FieldValues, PathValue, UseFormReturn } from "react-hook-form";

import { lookupCep, type CepLookupResult } from "../services/cep.service";
import { parseCep } from "../utils/masks";

export interface CepAddressFieldMap<T extends FieldValues> {
  street?: FieldPath<T>;
  neighborhood?: FieldPath<T>;
  city?: FieldPath<T>;
  stateCode?: FieldPath<T>;
  state?: FieldPath<T>;
}

/**
 * Deduplica o disparo do lookup de CEP entre digitação (ao completar 8 dígitos)
 * e perda de foco (`onBlur`), evitando consultas repetidas ao ViaCEP para o mesmo valor.
 */
export function useCepTrigger(onCep?: (cep: string) => void) {
  const lastTriggeredRef = useRef<string | null>(null);

  const handleChange = useCallback(
    (rawValue: string) => {
      const digits = parseCep(rawValue);
      if (digits.length < 8) {
        lastTriggeredRef.current = null;
        return;
      }
      if (onCep && lastTriggeredRef.current !== digits) {
        lastTriggeredRef.current = digits;
        onCep(digits);
      }
    },
    [onCep],
  );

  const handleBlur = useCallback(
    (rawValue: string | undefined) => {
      const digits = parseCep(rawValue ?? "");
      if (onCep && digits.length === 8 && lastTriggeredRef.current !== digits) {
        lastTriggeredRef.current = digits;
        onCep(digits);
      }
    },
    [onCep],
  );

  return { handleChange, handleBlur };
}

/**
 * Executa consulta de CEP com estado de carregamento e descarte de respostas
 * antigas caso o usuário altere o CEP antes da requisição anterior terminar.
 */
export function useCepLookup() {
  const [cepLoading, setCepLoading] = useState(false);
  const requestSeqRef = useRef(0);

  const fetchCep = useCallback(async (rawCep: string): Promise<CepLookupResult | null> => {
    const digits = parseCep(rawCep);
    if (digits.length !== 8) return null;

    const seq = ++requestSeqRef.current;
    setCepLoading(true);
    try {
      const result = await lookupCep(digits);
      if (seq !== requestSeqRef.current) return null;
      return result;
    } catch {
      return null;
    } finally {
      if (seq === requestSeqRef.current) {
        setCepLoading(false);
      }
    }
  }, []);

  return { cepLoading, fetchCep };
}

/**
 * Conecta um formulário `react-hook-form` à busca automática de endereço por CEP,
 * preenchendo apenas os campos retornados e revalidando-os após a resposta.
 */
export function useFormCepAutocomplete<T extends FieldValues>(
  { setValue, trigger }: Pick<UseFormReturn<T>, "setValue" | "trigger">,
  fields: CepAddressFieldMap<T>,
) {
  const { cepLoading, fetchCep } = useCepLookup();

  const handleCepLookup = useCallback(
    async (cep: string) => {
      const result = await fetchCep(cep);
      if (!result) return;

      const entries: Array<[FieldPath<T> | undefined, string]> = [
        [fields.street, result.street],
        [fields.neighborhood, result.neighborhood],
        [fields.city, result.city],
        [fields.stateCode, result.stateCode],
        [fields.state, result.state],
      ];

      const filledFields: FieldPath<T>[] = [];
      for (const [path, value] of entries) {
        if (!path || !value) continue;
        setValue(path, value as PathValue<T, FieldPath<T>>, {
          shouldDirty: true,
          shouldValidate: false,
        });
        filledFields.push(path);
      }

      // Valida só os campos realmente retornados: em CEPs gerais de cidade pequena
      // (`logradouro` vazio), evita acender erro vermelho em campos ainda não tocados.
      if (filledFields.length > 0) {
        trigger(filledFields).catch(() => {});
      }
    },
    [fetchCep, setValue, trigger, fields.street, fields.neighborhood, fields.city, fields.stateCode, fields.state],
  );

  return { cepLoading, handleCepLookup };
}
