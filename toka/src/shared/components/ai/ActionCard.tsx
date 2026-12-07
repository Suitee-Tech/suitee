import { useId, useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { Button } from "../../ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "../../ui/card";
import { Input } from "../../ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../ui/select";
import { Switch } from "../../ui/switch";
import { Textarea } from "../../ui/textarea";

export interface JsonSchemaProperty {
  type?: string;
  title?: string;
  description?: string;
  enum?: string[];
}

export interface JsonSchemaObject {
  type?: string;
  required?: string[];
  properties?: Record<string, JsonSchemaProperty>;
}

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
  onPrimary: (action: SuiteeAction, inputs: Record<string, unknown>) => void;
  onSecondary?: (action: SuiteeAction) => void;
  isLoading?: boolean;
};

const INPUT_LABELS: Record<string, string> = {
  date: "Data",
  start_date: "Data inicial",
  end_date: "Data final",
  due_date: "Vencimento",
  owner_id: "Proprietário",
  tenant_id: "Inquilino",
  property_id: "Imóvel",
  contract_id: "Contrato",
  amount: "Valor",
  value: "Valor",
  status: "Status",
  reason: "Motivo",
  note: "Observação",
};

function labelForInput(key: string, prop?: JsonSchemaProperty): string {
  if (typeof prop?.title === "string" && prop.title.trim()) return prop.title;
  return INPUT_LABELS[key] ?? key.replace(/_/g, " ");
}

function ActionField({
  fieldKey,
  prop,
  required,
  control,
  onChange,
}: {
  fieldKey: string;
  prop: JsonSchemaProperty;
  required: boolean;
  control: ReturnType<typeof useForm<Record<string, unknown>>>["control"];
  onChange: (key: string, value: unknown) => void;
}) {
  const inputId = useId();
  const val = useWatch({ control, name: fieldKey });
  const label = labelForInput(fieldKey, prop);
  const type = prop?.type;
  const enumValues = Array.isArray(prop?.enum) ? prop.enum : undefined;

  if (type === "string" && enumValues && enumValues.length > 0) {
    return (
      <div className="space-y-1">
        <label htmlFor={inputId} className="block text-xs font-medium text-muted-foreground">
          {label}
          {required && <span className="text-destructive ml-0.5">*</span>}
        </label>
        <Select value={String(val ?? "")} onValueChange={(next) => onChange(fieldKey, next)}>
          <SelectTrigger id={inputId} aria-required={required} className="h-9">
            <SelectValue placeholder="Selecione" />
          </SelectTrigger>
          <SelectContent>
            {enumValues.map((v) => (
              <SelectItem key={v} value={v}>
                {v}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    );
  }

  if (type === "boolean") {
    return (
      <div className="flex items-center justify-between gap-3 py-1">
        <label htmlFor={inputId} className="text-xs font-medium text-muted-foreground cursor-pointer">
          {label}
        </label>
        <Switch id={inputId} checked={Boolean(val)} onCheckedChange={(next) => onChange(fieldKey, next)} />
      </div>
    );
  }

  if (type === "number" || type === "integer") {
    return (
      <div className="space-y-1">
        <label htmlFor={inputId} className="block text-xs font-medium text-muted-foreground">
          {label}
          {required && <span className="text-destructive ml-0.5">*</span>}
        </label>
        <Input
          id={inputId}
          type="number"
          required={required}
          value={val === undefined || val === null ? "" : String(val)}
          onChange={(e) => onChange(fieldKey, e.target.value === "" ? undefined : Number(e.target.value))}
          className="h-9"
        />
      </div>
    );
  }

  if (type === "string" || type === undefined) {
    return (
      <div className="space-y-1">
        <label htmlFor={inputId} className="block text-xs font-medium text-muted-foreground">
          {label}
          {required && <span className="text-destructive ml-0.5">*</span>}
        </label>
        <Input
          id={inputId}
          required={required}
          value={typeof val === "string" || typeof val === "number" ? String(val) : ""}
          onChange={(e) => onChange(fieldKey, e.target.value)}
          className="h-9"
        />
      </div>
    );
  }

  return (
    <div className="space-y-1">
      <label htmlFor={inputId} className="block text-xs font-medium text-muted-foreground">
        {label}
      </label>
      <Textarea
        id={inputId}
        value={typeof val === "string" ? val : JSON.stringify(val ?? null, null, 2)}
        onChange={(e) => {
          try {
            onChange(fieldKey, JSON.parse(e.target.value));
          } catch {
            onChange(fieldKey, e.target.value);
          }
        }}
        className="min-h-[80px] font-mono text-xs"
      />
    </div>
  );
}

export function ActionCard({ action, onPrimary, onSecondary, isLoading }: Props) {
  const [showRaw, setShowRaw] = useState(false);
  const [rawDraft, setRawDraft] = useState("");
  const [rawError, setRawError] = useState<string | null>(null);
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

  const requiredSet = useMemo(() => {
    const req = schema?.required;
    return new Set(Array.isArray(req) ? req : []);
  }, [schema]);

  const hasSupportedSchema = useMemo(() => {
    if (!schema || typeof schema !== "object") return false;
    if (schema.type !== "object") return false;
    return Object.keys(properties).length > 0;
  }, [schema, properties]);

  const handleFieldChange = (key: string, value: unknown) => {
    form.setValue(key, value, { shouldDirty: true });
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
        setRawError(null);
        form.reset(parsed as Record<string, unknown>);
        onPrimary(action, parsed as Record<string, unknown>);
      } catch {
        setRawError("JSON inválido. Corrija a sintaxe antes de executar.");
      }
      return;
    }
    onPrimary(action, values || {});
  });

  return (
    <Card className="border-primary/25 bg-card shadow-token-sm gap-4">
      <CardHeader className="pb-0">
        <CardTitle className="text-sm font-semibold">{action.title}</CardTitle>
      </CardHeader>
      {(action.description || "").trim() !== "" && (
        <CardContent className="pt-0 text-sm text-muted-foreground">{action.description}</CardContent>
      )}
      {hasSupportedSchema && (
        <CardContent className="pt-0">
          <form onSubmit={submit} className="space-y-3">
            {!showRaw &&
              Object.entries(properties).map(([key, prop]) => (
                <ActionField
                  key={key}
                  fieldKey={key}
                  prop={prop}
                  required={requiredSet.has(key)}
                  control={form.control}
                  onChange={handleFieldChange}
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
              <Button type="submit" size="sm" loading={Boolean(isLoading)} loadingText="Executando…">
                {action.primary_label || "Executar"}
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={toggleRawMode} disabled={Boolean(isLoading)}>
                {showRaw ? "Campos" : action.secondary_label || "Editar JSON"}
              </Button>
            </div>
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
          >
            {action.primary_label || "Executar"}
          </Button>
          {onSecondary && (
            <Button type="button" onClick={() => onSecondary(action)} size="sm" variant="outline" disabled={Boolean(isLoading)}>
              {action.secondary_label || "Editar"}
            </Button>
          )}
        </CardFooter>
      )}
    </Card>
  );
}
