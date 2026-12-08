import { useId, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import type { RevealablePII } from "../../services/ai.service";
import { Badge } from "../../ui/badge";
import { Button } from "../../ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "../../ui/card";
import { Textarea } from "../../ui/textarea";
import { ActionField } from "./components/ActionCardFields";
import {
  isDocumentFieldKey,
  isEmailFieldKey,
  isNameFieldKey,
  isPhoneFieldKey,
  normalizeActionSubmitValues,
  validateActionFieldValue,
  validateAllActionInputs,
  type JsonSchemaObject,
  type JsonSchemaProperty,
} from "./components/actionValidation";
import { toolLabel, translateUiButtonLabelPtBR } from "./components/chatConstants";

export type { JsonSchemaObject, JsonSchemaProperty };

export type SuiteeAction = {
  id?: string;
  action_id?: string;
  tool_name?: string;
  title: string;
  description?: string;
  primary_label?: string;
  secondary_label?: string;
  confirm_message?: string;
  prefill?: string;
  inputs_schema?: JsonSchemaObject;
  inputs_default?: Record<string, unknown>;
};

type Props = {
  action: SuiteeAction;
  revealablePii?: RevealablePII[];
  wasExecuted?: boolean;
  onPrimary: (action: SuiteeAction, inputs: Record<string, unknown>) => void;
  onSecondary?: (action: SuiteeAction) => void;
  isLoading?: boolean;
};

function matchesRevealableKind(fieldKey: string, entryKind: string): boolean {
  const k = (entryKind || "").toLowerCase();
  if (!k) return true;
  if (isEmailFieldKey(fieldKey)) return k === "email";
  if (isPhoneFieldKey(fieldKey)) return k === "phone";
  if (isDocumentFieldKey(fieldKey)) return k === "cpf" || k === "cnpj" || k === "document";
  if (isNameFieldKey(fieldKey)) return k === "name";
  return true;
}

function formatActionTitle(action: SuiteeAction): string {
  const raw = (action.title || "").trim();
  const low = raw.toLowerCase();
  if (action.tool_name && (low.startsWith("executar ") || low === action.tool_name.toLowerCase())) {
    return toolLabel(action.tool_name);
  }
  if (!raw && action.tool_name) return toolLabel(action.tool_name);
  return raw || "Confirmar ação";
}

export function ActionCard({ action, revealablePii, wasExecuted, onPrimary, onSecondary, isLoading }: Props) {
  const [showRaw, setShowRaw] = useState(false);
  const [rawDraft, setRawDraft] = useState("");
  const [rawError, setRawError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [touchedFields, setTouchedFields] = useState<Record<string, boolean>>({});
  const rawInputId = useId();

  const schema = action.inputs_schema;
  const defaultValues = useMemo<Record<string, unknown>>(() => action.inputs_default || {}, [action.inputs_default]);
  const form = useForm<Record<string, unknown>>({ defaultValues });

  const properties = useMemo<Record<string, JsonSchemaProperty>>(() => {
    if (!schema || typeof schema !== "object") return {};
    const props = schema.properties;
    if (!props || typeof props !== "object") return {};
    return props;
  }, [schema]);

  const visibleProperties = useMemo<Record<string, JsonSchemaProperty>>(() => {
    const out: Record<string, JsonSchemaProperty> = {};
    for (const [k, v] of Object.entries(properties)) {
      if (k !== "dry_run") out[k] = v;
    }
    return out;
  }, [properties]);

  const requiredSet = useMemo(() => {
    const req = schema?.required;
    return new Set(Array.isArray(req) ? req : []);
  }, [schema]);

  const vaultProtectedFields = useMemo<Record<string, string>>(() => {
    if (!Array.isArray(revealablePii) || revealablePii.length === 0) return {};
    const out: Record<string, string> = {};
    for (const [key, rawDefault] of Object.entries(defaultValues)) {
      if (typeof rawDefault !== "string") continue;
      const trimmed = rawDefault.trim();
      if (!trimmed || (!trimmed.includes("*") && !trimmed.includes("•"))) continue;
      const match = revealablePii.find((entry) => {
        if (!matchesRevealableKind(key, entry.kind)) return false;
        const em = (entry.masked || "").trim();
        return isEmailFieldKey(key) ? em.toLowerCase() === trimmed.toLowerCase() : em === trimmed;
      });
      if (match) {
        out[key] = trimmed;
      }
    }
    return out;
  }, [defaultValues, revealablePii]);

  const hasSupportedSchema = useMemo(() => {
    if (!schema || typeof schema !== "object") return false;
    if (schema.type !== "object") return false;
    return Object.keys(visibleProperties).length > 0;
  }, [schema, visibleProperties]);

  const revalidateField = (key: string, nextValue: unknown) => {
    const prop = visibleProperties[key];
    const msg = validateActionFieldValue(key, nextValue, requiredSet.has(key), prop, vaultProtectedFields[key]);
    setFieldErrors((prev) => {
      if (!msg && !prev[key]) return prev;
      const next = { ...prev };
      if (msg) {
        next[key] = msg;
      } else {
        delete next[key];
      }
      return next;
    });
  };

  const handleFieldChange = (key: string, value: unknown) => {
    form.setValue(key, value, { shouldDirty: true });
    if (touchedFields[key] || fieldErrors[key]) {
      revalidateField(key, value);
    }
  };

  const handleFieldBlur = (key: string) => {
    setTouchedFields((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
    revalidateField(key, form.getValues(key));
  };

  const toggleRawMode = () => {
    if (!showRaw) {
      setRawDraft(JSON.stringify(form.getValues() ?? {}, null, 2));
      setRawError(null);
      setShowRaw(true);
    } else {
      setRawError(null);
      setShowRaw(false);
    }
  };

  const submit = form.handleSubmit((values) => {
    if (showRaw) {
      try {
        const parsed = JSON.parse(rawDraft);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          setRawError("O JSON deve ser um objeto válido.");
          return;
        }
        const validation = validateAllActionInputs(
          visibleProperties,
          parsed as Record<string, unknown>,
          requiredSet,
          vaultProtectedFields,
        );
        if (Object.keys(validation).length > 0) {
          setFieldErrors(validation);
          setRawError(Object.values(validation)[0]);
          return;
        }
        setRawError(null);
        setFieldErrors({});
        const normalized = normalizeActionSubmitValues(visibleProperties, parsed as Record<string, unknown>);
        form.reset(normalized);
        onPrimary(action, normalized);
      } catch {
        setRawError("JSON inválido. Corrija a sintaxe antes de executar.");
      }
      return;
    }

    const currentValues = values || {};
    const validation = validateAllActionInputs(visibleProperties, currentValues, requiredSet, vaultProtectedFields);
    if (Object.keys(validation).length > 0) {
      const nextTouched: Record<string, boolean> = {};
      for (const key of Object.keys(validation)) nextTouched[key] = true;
      setTouchedFields((prev) => ({ ...prev, ...nextTouched }));
      setFieldErrors(validation);
      return;
    }
    setFieldErrors({});
    onPrimary(action, normalizeActionSubmitValues(visibleProperties, currentValues));
  });

  const isExecutedUnmodified = Boolean(wasExecuted && !form.formState.isDirty && !showRaw);

  return (
    <Card className="border-primary/25 bg-card shadow-token-sm gap-4">
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-0">
        <CardTitle className="text-sm font-semibold">{formatActionTitle(action)}</CardTitle>
        {wasExecuted && (
          <Badge variant="neutral" className="shrink-0 rounded-full text-caption">
            Enviada
          </Badge>
        )}
      </CardHeader>
      {(action.description || "").trim() !== "" && (
        <CardContent className="pt-0 text-sm text-muted-foreground">{action.description}</CardContent>
      )}
      {hasSupportedSchema && (
        <CardContent className="pt-0">
          <form onSubmit={submit} noValidate className="space-y-3">
            {!showRaw &&
              Object.entries(visibleProperties).map(([key, prop]) => (
                <ActionField
                  key={key}
                  fieldKey={key}
                  toolName={action.tool_name}
                  prop={prop}
                  required={requiredSet.has(key)}
                  vaultProtectedMask={vaultProtectedFields[key]}
                  control={form.control}
                  error={fieldErrors[key]}
                  onChange={handleFieldChange}
                  onBlur={handleFieldBlur}
                />
              ))}
            {showRaw && (
              <div className="space-y-1.5">
                <label htmlFor={rawInputId} className="block text-xs font-medium text-muted-foreground">
                  Parâmetros em JSON
                </label>
                <Textarea
                  id={rawInputId}
                  value={rawDraft}
                  onChange={(e) => {
                    const next = e.target.value;
                    setRawDraft(next);
                    try {
                      const parsed = JSON.parse(next);
                      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                        form.reset(parsed as Record<string, unknown>);
                        setRawError(null);
                      } else {
                        setRawError("Use um objeto JSON chave-valor.");
                      }
                    } catch {
                      setRawError("JSON incompleto ou inválido.");
                    }
                  }}
                  aria-invalid={Boolean(rawError)}
                  className="min-h-[140px] font-mono text-xs"
                />
                {rawError && <p className="text-caption text-destructive">{rawError}</p>}
              </div>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                type="submit"
                size="sm"
                loading={Boolean(isLoading)}
                loadingText="Executando…"
                disabled={isExecutedUnmodified}
              >
                {translateUiButtonLabelPtBR(action.primary_label || "Executar")}
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={toggleRawMode} disabled={Boolean(isLoading)}>
                {showRaw ? "Campos" : translateUiButtonLabelPtBR(action.secondary_label || "Editar JSON")}
              </Button>
            </div>
            {isExecutedUnmodified && (
              <p className="text-caption text-muted-foreground">
                Ação já enviada. Altere algum campo se precisar reenviar.
              </p>
            )}
          </form>
        </CardContent>
      )}
      {!hasSupportedSchema && (
        <CardFooter className="gap-2 pt-0">
          <Button
            type="button"
            onClick={() => onPrimary(action, {})}
            size="sm"
            loading={Boolean(isLoading)}
            loadingText="Executando…"
            disabled={Boolean(wasExecuted)}
          >
            {translateUiButtonLabelPtBR(action.primary_label || "Executar")}
          </Button>
          {onSecondary && (
            <Button type="button" onClick={() => onSecondary(action)} size="sm" variant="outline" disabled={Boolean(isLoading)}>
              {translateUiButtonLabelPtBR(action.secondary_label || "Editar")}
            </Button>
          )}
        </CardFooter>
      )}
    </Card>
  );
}
