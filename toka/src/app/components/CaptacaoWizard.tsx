import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { useForm, type SubmitHandler } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Building2,
  Check,
  Image as ImageIcon,
  Loader2,
  MapPin,
  Plus,
  Trash2,
  User,
  Users,
  X,
} from "lucide-react";
import { clsx } from "clsx";
import { toast } from "sonner";
import { ExpandableSidePanel } from "./ExpandableSidePanel";
import { PropertyPicker } from "./PropertyPicker";
import { DeferredMediaSection } from "./DeferredMediaSection";
import { useAgentsContext } from "../context/AgentsContext";
import { useLeadsContext } from "../context/LeadsContext";
import { usePropertiesContext } from "../context/PropertiesContext";
import {
  captacaoService,
  type CaptacaoCapturingBrokerInput,
  type CaptacaoOwnerInput,
} from "../services/captacao.service";
import { propertyService } from "../services/property.service";
import { leadService } from "../services/lead.service";
import { unwrapApiData } from "../services/api";
import type { PropertyDTO } from "../services/property.service";
import { formatMoneyBR0, parseMoneyBR0, formatCurrencyBRL0 } from "../utils/format";
import { formatCep, onlyDigits } from "../utils/masks";

/**
 * Phase 7 — CaptacaoWizard refactor (full rewrite).
 *
 * Replaces the previous Dialog-based 3-step modal with an
 * ExpandableSidePanel (system-wide UX pattern), driven by react-hook-form
 * + zod for validation, masked monetary/CEP inputs, support for both
 * "novo imóvel" and "imóvel já cadastrado" branches, full Address form,
 * multiple capturing brokers, and automatic owner-lead conversion on
 * success.
 *
 * Steps:
 *  1. Origem  — novo OU existente.
 *  2. Owner   — proprietário (lead com role=owner / leadType=captacao).
 *  3. Imóvel  — title, type, listing_type, condition, valor (só novo).
 *  4. Endereço — CEP + logradouro completo (só novo).
 *  5. Captadores — broker + role + CRECI (mín 1, plus add).
 *
 * On submit:
 *  - Novo:        POST /captacao  (gateway → toca-core agregador)
 *  - Existente:   POST /properties/:id/owners + capturing-brokers
 *  - Em ambos:    convertToClient(ownerLeadId, role='owner') + status update
 *  - refreshProperties() pra evitar 404 em PropertyDetails (Phase 7.0)
 */

const ORIGIN = ["novo", "existente"] as const;
const PROPERTY_TYPES = ["apartment", "house", "land", "commercial"] as const;
const LISTING_TYPES = ["sale", "rent", "exchange"] as const;
const CONDITIONS = ["new", "used", "under_construction"] as const;

// Tipo de corretagem orienta a comissão e mapeia para o role legado do backend
// (BrokerRole em property.service.ts). A UI fala "captação / atendimento /
// visita"; o adapter no submit traduz para captador / fechamento / visitador.
const BROKERAGE_TYPES = ["captacao", "atendimento", "visita"] as const;
type BrokerageType = (typeof BROKERAGE_TYPES)[number];

const BROKERAGE_TYPE_LABELS: Record<BrokerageType, string> = {
  captacao: "Captação",
  atendimento: "Atendimento",
  visita: "Visita",
};

const BROKERAGE_TYPE_HINT: Record<BrokerageType, string> = {
  captacao: "Corretor que captou o imóvel",
  atendimento: "Corretor responsável pelo lead",
  visita: "Corretor que conduziu a visita",
};

// Mapeia o tipo de corretagem (UI) para o role legado aceito pelo backend.
// Mantemos a mesma cobertura semântica sem quebrar o contrato existente.
function brokerageTypeToLegacyRole(t: BrokerageType): "captador" | "fechamento" | "visitador" {
  switch (t) {
    case "captacao":
      return "captador";
    case "atendimento":
      return "fechamento";
    case "visita":
      return "visitador";
  }
}

const captadorSchema = z.object({
  broker_id: z.string().min(1, "Selecione um corretor"),
  brokerage_type: z.enum(BROKERAGE_TYPES),
  commission_pct: z.number().min(0, "Comissão não pode ser negativa").max(100, "Máximo 100%"),
  creci: z.string().optional(),
});

// Phase 8.3 — schema do array de imagens. `pending_file` é opcional (só
// presente para uploads); `url` pode ser blob (preview) ou URL externa.
// O wizard separa essas duas categorias no submit.
const mediaImageSchema = z.object({
  url: z.string().optional(),
  pending_file: z.any().optional(),
  description: z.string().optional(),
});

const captacaoSchema = z
  .object({
    origin: z.enum(ORIGIN),
    owner_lead_id: z.string().min(1, "Selecione um proprietário"),
    existing_property_id: z.string().optional(),

    title: z.string().optional(),
    property_type: z.enum(PROPERTY_TYPES).optional(),
    listing_type: z.enum(LISTING_TYPES).optional(),
    condition: z.enum(CONDITIONS).optional(),
    value_cents: z.number().optional(),
    description: z.string().optional(),

    address_postal_code: z.string().optional(),
    address_street: z.string().optional(),
    address_number: z.string().optional(),
    address_complement: z.string().optional(),
    address_neighborhood: z.string().optional(),
    address_city: z.string().optional(),
    address_state: z.string().optional(),
    address_state_code: z.string().optional(),

    capturing_brokers: z.array(captadorSchema).min(1, "Adicione ao menos um captador"),

    // Phase 8.3 — opcional. Items podem ter `url` (externa ou blob preview)
    // ou `pending_file` (será uploadado pós-submit).
    images: z.array(mediaImageSchema).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.origin === "existente") {
      if (!data.existing_property_id) {
        ctx.addIssue({
          path: ["existing_property_id"],
          code: z.ZodIssueCode.custom,
          message: "Selecione um imóvel cadastrado",
        });
      }
      return;
    }
    if (!data.title || data.title.trim().length < 3) {
      ctx.addIssue({ path: ["title"], code: z.ZodIssueCode.custom, message: "Título deve ter ao menos 3 caracteres" });
    }
    if (!data.property_type) {
      ctx.addIssue({ path: ["property_type"], code: z.ZodIssueCode.custom, message: "Tipo é obrigatório" });
    }
    if (!data.listing_type) {
      ctx.addIssue({ path: ["listing_type"], code: z.ZodIssueCode.custom, message: "Operação é obrigatória" });
    }
    if (!data.condition) {
      ctx.addIssue({ path: ["condition"], code: z.ZodIssueCode.custom, message: "Condição é obrigatória" });
    }
    if (!data.value_cents || data.value_cents <= 0) {
      ctx.addIssue({ path: ["value_cents"], code: z.ZodIssueCode.custom, message: "Valor deve ser positivo" });
    }
    if (!data.address_postal_code || onlyDigits(data.address_postal_code).length !== 8) {
      ctx.addIssue({ path: ["address_postal_code"], code: z.ZodIssueCode.custom, message: "CEP inválido" });
    }
    if (!data.address_street?.trim()) {
      ctx.addIssue({ path: ["address_street"], code: z.ZodIssueCode.custom, message: "Logradouro é obrigatório" });
    }
    if (!data.address_number?.trim()) {
      ctx.addIssue({ path: ["address_number"], code: z.ZodIssueCode.custom, message: "Número é obrigatório" });
    }
    if (!data.address_neighborhood?.trim()) {
      ctx.addIssue({ path: ["address_neighborhood"], code: z.ZodIssueCode.custom, message: "Bairro é obrigatório" });
    }
    if (!data.address_city?.trim()) {
      ctx.addIssue({ path: ["address_city"], code: z.ZodIssueCode.custom, message: "Cidade é obrigatória" });
    }
    if (!data.address_state_code || data.address_state_code.length !== 2) {
      ctx.addIssue({ path: ["address_state_code"], code: z.ZodIssueCode.custom, message: "UF deve ter 2 letras" });
    }
  });

type CaptacaoFormValues = z.infer<typeof captacaoSchema>;

// Phase 8.3 — wizard cresceu para 6 steps. O step 5 (Mídia) é opcional e
// é pulado no modo "imóvel existente" (property já tem images via PropertyDetails).
type Step = 1 | 2 | 3 | 4 | 5 | 6;
const TOTAL_STEPS = 6;

interface CaptacaoWizardProps {
  open: boolean;
  onClose: () => void;
  /** Phase 7.5 dir1 — when opened from a captação-lead, pre-select it. */
  initialOwnerLeadId?: string;
}

export function CaptacaoWizard({ open, onClose, initialOwnerLeadId }: CaptacaoWizardProps) {
  const navigate = useNavigate();
  const { leads, updateLeadStatus } = useLeadsContext();
  const { agents } = useAgentsContext();
  const { properties, fetchProperties } = usePropertiesContext();
  const [step, setStep] = useState<Step>(1);
  const [submitting, setSubmitting] = useState(false);

  const form = useForm<CaptacaoFormValues>({
    resolver: zodResolver(captacaoSchema),
    defaultValues: {
      origin: "novo",
      owner_lead_id: initialOwnerLeadId ?? "",
      property_type: "apartment",
      listing_type: "sale",
      condition: "used",
      value_cents: 0,
      capturing_brokers: [
        { broker_id: "", brokerage_type: "captacao", commission_pct: 100, creci: "" },
      ],
      address_state_code: "",
      images: [],
    },
  });

  const origin = form.watch("origin");
  const listingType = form.watch("listing_type");
  const valueCents = form.watch("value_cents") ?? 0;
  const capturingBrokers = form.watch("capturing_brokers");
  const ownerLeadId = form.watch("owner_lead_id");
  const totalCommission = (capturingBrokers ?? []).reduce(
    (acc, b) => acc + (Number.isFinite(b?.commission_pct) ? Number(b.commission_pct) : 0),
    0,
  );

  const ownerLeads = useMemo(
    () => leads.filter(l => l.leadType === "captacao" || (l as any).role === "owner"),
    [leads],
  );

  const propertyOptions = useMemo(
    () =>
      properties.map(p => ({
        id: p.id,
        title: p.title,
        displayId: (p as any).display_id || (p as any).displayId,
        address: typeof p.address === "object" ? (p.address as any) : undefined,
      })),
    [properties],
  );

  useEffect(() => {
    if (open) {
      form.reset({
        origin: "novo",
        owner_lead_id: initialOwnerLeadId ?? "",
        property_type: "apartment",
        listing_type: "sale",
        condition: "used",
        value_cents: 0,
        capturing_brokers: [
          { broker_id: "", brokerage_type: "captacao", commission_pct: 100, creci: "" },
        ],
        address_state_code: "",
        images: [],
      });
      setStep(1);
    }
  }, [open, initialOwnerLeadId, form]);

  const handleClose = () => {
    setStep(1);
    setSubmitting(false);
    onClose();
  };

  // Quando o proprietário é selecionado e o lead tem um corretor de
  // atendimento (agentId), sugerimos automaticamente uma linha "atendimento"
  // com 50% de comissão, balanceando contra a captação inicial em 100%.
  // O usuário pode editar/remover. Idempotente: só roda se ainda não há
  // uma linha de atendimento configurada.
  useEffect(() => {
    if (!ownerLeadId) return;
    const lead = leads.find(l => l.id === ownerLeadId);
    const servingBrokerId = lead?.agentId;
    if (!servingBrokerId) return;
    const current = form.getValues("capturing_brokers") ?? [];
    const hasAtendimento = current.some(
      b => b.brokerage_type === "atendimento" || b.broker_id === servingBrokerId,
    );
    if (hasAtendimento) return;
    const captacaoIdx = current.findIndex(b => b.brokerage_type === "captacao");
    const next = [...current];
    if (captacaoIdx >= 0) {
      next[captacaoIdx] = { ...next[captacaoIdx], commission_pct: 50 };
    }
    next.push({
      broker_id: servingBrokerId,
      brokerage_type: "atendimento",
      commission_pct: 50,
      creci: "",
    });
    form.setValue("capturing_brokers", next, { shouldValidate: false, shouldDirty: false });
  }, [ownerLeadId, leads, form]);

  const goNext = async () => {
    // Phase 8.3 — wizard agora tem 6 steps:
    //   1.Origem · 2.Owner · 3.Imóvel · 4.Endereço · 5.Mídia · 6.Captadores
    // No modo "imóvel existente" pulamos 4 e 5 (a property já tem endereço
    // e imagens cadastradas via PropertyDetails). Step 5 (Mídia) é
    // sempre opcional — não há validação obrigatória.
    const fieldsByStep: Record<Step, (keyof CaptacaoFormValues)[]> = {
      1: ["origin"],
      2: ["owner_lead_id"],
      3: origin === "existente"
        ? ["existing_property_id"]
        : ["title", "property_type", "listing_type", "condition", "value_cents"],
      4: origin === "existente"
        ? []
        : [
          "address_postal_code", "address_street", "address_number",
          "address_neighborhood", "address_city", "address_state_code",
        ],
      5: [], // Mídia — opcional, sem campos required
      6: ["capturing_brokers"],
    };
    const ok = await form.trigger(fieldsByStep[step]);
    if (!ok) return;
    // Modo "existente": pula direto de 3 → 6 (sem endereço nem mídia).
    if (step === 3 && origin === "existente") {
      setStep(6);
      return;
    }
    if (step < TOTAL_STEPS) setStep((step + 1) as Step);
  };

  const goPrev = () => {
    if (step === 6 && origin === "existente") {
      setStep(3);
      return;
    }
    if (step === 1) {
      handleClose();
      return;
    }
    setStep((step - 1) as Step);
  };

  const onSubmit: SubmitHandler<CaptacaoFormValues> = async (values) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      let createdId: string | null = null;

      const owners: CaptacaoOwnerInput[] = [
        { owner_id: values.owner_lead_id, owner_type: "person", percentage: 100 },
      ];
      const capturing_brokers: CaptacaoCapturingBrokerInput[] = values.capturing_brokers.map(cb => ({
        broker_id: cb.broker_id,
        role: brokerageTypeToLegacyRole(cb.brokerage_type),
        brokerage_type: cb.brokerage_type,
        commission_pct: cb.commission_pct,
        creci: cb.creci || undefined,
      }));

      if (values.origin === "existente" && values.existing_property_id) {
        const propId = values.existing_property_id;
        await propertyService.addOwner(propId, {
          owner_id: values.owner_lead_id,
          owner_type: "person",
          percentage: 100,
        });
        await Promise.all(
          capturing_brokers.map(cb =>
            propertyService.addCapturingBroker(propId, {
              broker_id: cb.broker_id,
              role: cb.role,
              brokerage_type: cb.brokerage_type,
              commission_pct: cb.commission_pct,
              creci: cb.creci,
            }),
          ),
        );
        createdId = propId;
      } else {
        const valueAmount = (values.value_cents ?? 0) / 100;

        // Phase 8.3 — separa images em URLs externas (vão no body do POST
        // /captacao) e files pendentes (uploadados depois).
        const images = values.images ?? [];
        const externalImages = images
          .filter(i => !i.pending_file && i.url && !i.url.startsWith("blob:"))
          .map((img, idx) => ({
            url: img.url!,
            description: img.description ?? "",
            order: idx,
          }));
        const pendingFiles = images.filter(i => i.pending_file).map(i => i.pending_file as File);

        const property: any = {
          title: values.title!.trim(),
          status: "prospecting",
          publication_status: "draft",
          property_type: values.property_type,
          listing_type: values.listing_type,
          condition: values.condition,
          description: values.description?.trim() || undefined,
          address: {
            street: values.address_street!.trim(),
            number: values.address_number!.trim(),
            complement: values.address_complement?.trim() || "",
            neighborhood: values.address_neighborhood!.trim(),
            city: values.address_city!.trim(),
            state: values.address_state?.trim() || values.address_state_code!.toUpperCase(),
            state_code: values.address_state_code!.toUpperCase(),
            postal_code: formatCep(values.address_postal_code!),
            country: "Brasil",
            country_code: "BR",
          },
          pricing: values.listing_type === "rent"
            ? { rent_price: { current_amount: valueAmount, currency: "BRL" } }
            : { sale_price: { current_amount: valueAmount, currency: "BRL" } },
          // URLs externas já entram no agregador. Files pendentes uploadam
          // depois (precisam do property.id retornado).
          ...(externalImages.length > 0 ? { media: { images: externalImages } } : {}),
        };

        const idemKey = `captacao-${values.owner_lead_id}-${Date.now()}`;
        const res = await captacaoService.criar({ property, owners, capturing_brokers }, idemKey);
        const created = unwrapApiData<PropertyDTO>(res);
        createdId = created?.id ?? null;

        // Phase 8.3 — upload deferred dos pending_files. Cada upload, com
        // a mudança de Phase 8.1 no backend, persiste atomicamente em
        // Property.Media.Images[]. Toleramos falha individual: imagem
        // que falhar fica logada mas o wizard segue.
        if (createdId && pendingFiles.length > 0) {
          const results = await Promise.allSettled(
            pendingFiles.map(f => propertyService.uploadImage(createdId!, f)),
          );
          const failed = results.filter(r => r.status === "rejected").length;
          if (failed > 0) {
            toast.error(`${failed} imagem(ns) não foram enviadas. Tente novamente em PropertyDetails.`);
          }
        }
      }

      // Phase 7.5 dir2 — convert owner-lead to client (role=owner) so the
      // lead lifecycle reflects the captação. Best-effort: if it fails we
      // still navigate, since the property+owner link succeeded.
      try {
        await leadService.convertToClient(values.owner_lead_id, { role: "owner" });
        await updateLeadStatus(values.owner_lead_id, "Convertido");
      } catch (e) {
        console.warn("convertToClient post-captação falhou (lead pode já estar convertido)", e);
      }

      // Phase 7.0 — refresh CRM context so PropertyDetails finds the new id.
      await fetchProperties();

      toast.success("Captação registrada com sucesso");
      handleClose();
      if (createdId) {
        navigate(`/imoveis/${createdId}`);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Erro ao registrar captação";
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ExpandableSidePanel
      open={open}
      onClose={handleClose}
      defaultSize="2xl"
      expandedSize="full"
      renderHeader={({ closeButton, expandButton }) => (
        <div className="flex-none px-6 py-4 border-b border-border bg-card flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-primary-50 flex items-center justify-center shrink-0">
              <Briefcase className="w-5 h-5 text-primary-600" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-foreground">Iniciar Captação</h2>
              <p className="text-xs text-muted-foreground">
                Passo {step} de {TOTAL_STEPS}
                {" — "}
                {step === 1 && "Origem do imóvel"}
                {step === 2 && "Proprietário"}
                {step === 3 && (origin === "existente" ? "Selecionar imóvel" : "Imóvel: dados básicos")}
                {step === 4 && "Endereço"}
                {step === 5 && "Mídia (opcional)"}
                {step === 6 && "Equipe e comissões"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {expandButton}
            {closeButton}
          </div>
        </div>
      )}
    >
      <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col flex-1 min-h-0">
        {/* Stepper */}
        <div className="flex-none px-6 pt-4 pb-2 border-b border-border bg-muted/40">
          <div className="flex items-center gap-1.5">
            {[1, 2, 3, 4, 5, 6].map(n => {
              // Modo "existente" pula Endereço (4) e Mídia (5).
              const skip = origin === "existente" && (n === 4 || n === 5);
              return (
                <div key={n} className={clsx("flex items-center gap-1.5 flex-1", skip && "opacity-40")}>
                  <div
                    className={clsx(
                      "w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold border-2 transition-colors shrink-0",
                      step >= n
                        ? "bg-primary-600 text-white border-primary-600"
                        : "bg-card text-muted-foreground border-border",
                    )}
                  >
                    {step > n ? <Check className="w-3.5 h-3.5" /> : n}
                  </div>
                  {n < TOTAL_STEPS && (
                    <div className={clsx("flex-1 h-0.5", step > n ? "bg-primary-600" : "bg-border")} />
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Body — scrollable */}
        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5 space-y-5">
          {step === 1 && (
            <section className="space-y-3">
              <SectionTitle icon={Briefcase} title="Origem do imóvel" subtitle="Você está captando um imóvel novo ou anexando proprietário a um já cadastrado?" />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {ORIGIN.map(o => {
                  const checked = origin === o;
                  return (
                    <label
                      key={o}
                      className={clsx(
                        "rounded-xl border-2 p-4 cursor-pointer transition-all",
                        checked ? "border-primary-600 bg-primary-50" : "border-border hover:border-primary-200",
                      )}
                    >
                      <input
                        type="radio"
                        value={o}
                        {...form.register("origin")}
                        className="sr-only"
                      />
                      <div className="flex items-start gap-2">
                        <div className={clsx("w-5 h-5 rounded-full border-2 mt-0.5 flex items-center justify-center shrink-0", checked ? "border-primary-600" : "border-border")}>
                          {checked && <div className="w-2.5 h-2.5 rounded-full bg-primary-600" />}
                        </div>
                        <div>
                          <p className="text-sm font-bold text-foreground">
                            {o === "novo" ? "Imóvel novo" : "Imóvel já cadastrado"}
                          </p>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {o === "novo" ? "Cadastrar imóvel + owner + captador num único fluxo." : "Adicionar owner/captador a uma property existente."}
                          </p>
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </section>
          )}

          {step === 2 && (
            <section className="space-y-3">
              <SectionTitle icon={User} title="Proprietário" subtitle="Lead com tipo Captação ou role=owner." />
              <select
                {...form.register("owner_lead_id")}
                className="w-full px-3 py-2.5 rounded-lg border border-border bg-card text-sm focus:ring-2 focus:ring-primary/30 focus:outline-none"
              >
                <option value="">Selecione um proprietário…</option>
                {ownerLeads.length === 0 && (
                  <option disabled>Nenhum lead-captação cadastrado</option>
                )}
                {ownerLeads.map(l => (
                  <option key={l.id} value={l.id}>
                    {l.name}{l.email ? ` · ${l.email}` : ""}
                  </option>
                ))}
              </select>
              <FieldError error={form.formState.errors.owner_lead_id?.message} />
              <p className="text-xs text-muted-foreground">
                Não encontrou? Cadastre antes pelo botão "Novo Lead" (tipo Captação).
              </p>
            </section>
          )}

          {step === 3 && origin === "existente" && (
            <section className="space-y-3">
              <SectionTitle icon={Building2} title="Imóvel já cadastrado" subtitle="Selecione na lista de imóveis do tenant." />
              <PropertyPicker
                properties={propertyOptions}
                value={form.watch("existing_property_id")}
                onChange={(id) => form.setValue("existing_property_id", id, { shouldValidate: true })}
                placeholder="Selecione um imóvel…"
                includeNone={false}
              />
              <FieldError error={form.formState.errors.existing_property_id?.message} />
            </section>
          )}

          {step === 3 && origin === "novo" && (
            <section className="space-y-4">
              <SectionTitle icon={Building2} title="Imóvel" subtitle="Dados básicos. Detalhes (fotos, áreas, comodidades) ficam para depois em PropertyDetails." />
              <Field label="Título" error={form.formState.errors.title?.message}>
                <input
                  {...form.register("title")}
                  type="text"
                  placeholder="Ex.: Apartamento Vila Olímpia 75m²"
                  className="w-full px-3 py-2.5 rounded-lg border border-border bg-card text-sm focus:ring-2 focus:ring-primary/30 focus:outline-none"
                />
              </Field>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Field label="Tipo" error={form.formState.errors.property_type?.message}>
                  <select {...form.register("property_type")} className="w-full px-3 py-2.5 rounded-lg border border-border bg-card text-sm">
                    <option value="apartment">Apartamento</option>
                    <option value="house">Casa</option>
                    <option value="land">Terreno</option>
                    <option value="commercial">Comercial</option>
                  </select>
                </Field>
                <Field label="Operação" error={form.formState.errors.listing_type?.message}>
                  <select {...form.register("listing_type")} className="w-full px-3 py-2.5 rounded-lg border border-border bg-card text-sm">
                    <option value="sale">Venda</option>
                    <option value="rent">Locação</option>
                    <option value="exchange">Permuta</option>
                  </select>
                </Field>
                <Field label="Condição" error={form.formState.errors.condition?.message}>
                  <select {...form.register("condition")} className="w-full px-3 py-2.5 rounded-lg border border-border bg-card text-sm">
                    <option value="new">Novo</option>
                    <option value="used">Usado</option>
                    <option value="under_construction">Em construção</option>
                  </select>
                </Field>
              </div>
              <Field
                label={listingType === "rent" ? "Valor do aluguel mensal (R$)" : "Valor do imóvel (R$)"}
                error={form.formState.errors.value_cents?.message}
                hint={valueCents > 0 ? formatCurrencyBRL0(valueCents / 100) : undefined}
              >
                <input
                  type="text"
                  inputMode="numeric"
                  value={formatMoneyBR0(valueCents / 100)}
                  onChange={(e) => {
                    const val = parseMoneyBR0(e.target.value) ?? 0;
                    form.setValue("value_cents", Math.round(val * 100), { shouldValidate: true });
                  }}
                  placeholder="850.000"
                  className="w-full px-3 py-2.5 rounded-lg border border-border bg-card text-sm focus:ring-2 focus:ring-primary/30 focus:outline-none"
                />
              </Field>
              <Field label="Descrição (opcional)" error={undefined}>
                <textarea
                  {...form.register("description")}
                  rows={3}
                  className="w-full px-3 py-2.5 rounded-lg border border-border bg-card text-sm focus:ring-2 focus:ring-primary/30 focus:outline-none resize-none"
                  placeholder="Detalhes diferenciais do imóvel…"
                />
              </Field>
            </section>
          )}

          {step === 4 && origin === "novo" && (
            <section className="space-y-4">
              <SectionTitle icon={MapPin} title="Endereço completo" subtitle="Necessário para captação. Para autocomplete via CEP, edite depois em PropertyDetails." />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Field label="CEP" error={form.formState.errors.address_postal_code?.message}>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={formatCep(form.watch("address_postal_code") ?? "")}
                    onChange={(e) => {
                      form.setValue("address_postal_code", onlyDigits(e.target.value).slice(0, 8), { shouldValidate: true });
                    }}
                    placeholder="00000-000"
                    className="w-full px-3 py-2.5 rounded-lg border border-border bg-card text-sm focus:ring-2 focus:ring-primary/30 focus:outline-none"
                  />
                </Field>
                <div className="sm:col-span-2">
                  <Field label="Logradouro" error={form.formState.errors.address_street?.message}>
                    <input
                      {...form.register("address_street")}
                      type="text"
                      placeholder="Rua/Av."
                      className="w-full px-3 py-2.5 rounded-lg border border-border bg-card text-sm focus:ring-2 focus:ring-primary/30 focus:outline-none"
                    />
                  </Field>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Field label="Número" error={form.formState.errors.address_number?.message}>
                  <input
                    {...form.register("address_number")}
                    type="text"
                    placeholder="123"
                    className="w-full px-3 py-2.5 rounded-lg border border-border bg-card text-sm focus:ring-2 focus:ring-primary/30 focus:outline-none"
                  />
                </Field>
                <div className="sm:col-span-2">
                  <Field label="Complemento (opcional)" error={undefined}>
                    <input
                      {...form.register("address_complement")}
                      type="text"
                      placeholder="Ap. 42, bloco B"
                      className="w-full px-3 py-2.5 rounded-lg border border-border bg-card text-sm focus:ring-2 focus:ring-primary/30 focus:outline-none"
                    />
                  </Field>
                </div>
              </div>
              <Field label="Bairro" error={form.formState.errors.address_neighborhood?.message}>
                <input
                  {...form.register("address_neighborhood")}
                  type="text"
                  className="w-full px-3 py-2.5 rounded-lg border border-border bg-card text-sm focus:ring-2 focus:ring-primary/30 focus:outline-none"
                />
              </Field>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <Field label="Cidade" error={form.formState.errors.address_city?.message}>
                    <input
                      {...form.register("address_city")}
                      type="text"
                      className="w-full px-3 py-2.5 rounded-lg border border-border bg-card text-sm focus:ring-2 focus:ring-primary/30 focus:outline-none"
                    />
                  </Field>
                </div>
                <Field label="UF" error={form.formState.errors.address_state_code?.message}>
                  <input
                    type="text"
                    maxLength={2}
                    value={form.watch("address_state_code") ?? ""}
                    onChange={(e) => form.setValue("address_state_code", e.target.value.toUpperCase().slice(0, 2), { shouldValidate: true })}
                    placeholder="SP"
                    className="w-full px-3 py-2.5 rounded-lg border border-border bg-card text-sm uppercase focus:ring-2 focus:ring-primary/30 focus:outline-none"
                  />
                </Field>
              </div>
            </section>
          )}

          {/* Phase 8.3 — Step 5: Mídia. Sempre opcional. Pulado no modo
              "existente" (property já tem images via PropertyDetails). */}
          {step === 5 && origin === "novo" && (
            <section className="space-y-3">
              <SectionTitle icon={ImageIcon} title="Mídia" subtitle="Fotos do imóvel. Pode pular e adicionar depois em PropertyDetails." />
              <DeferredMediaSection
                control={form.control}
                register={form.register}
                watch={form.watch}
                setValue={form.setValue}
                name="images"
              />
            </section>
          )}

          {step === 6 && (
            <section className="space-y-3">
              <SectionTitle
                icon={Users}
                title="Equipe e comissões"
                subtitle="Distribua a comissão entre quem participou da captação, atendimento e visita. O total ideal é 100%."
              />
              {capturingBrokers.map((row, idx) => {
                const errors = form.formState.errors.capturing_brokers?.[idx];
                const tipoAtual = (row?.brokerage_type ?? "captacao") as BrokerageType;
                return (
                  <div key={idx} className="rounded-xl border border-border p-4 space-y-3 bg-muted/30">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                        Participante {idx + 1}
                      </p>
                      {capturingBrokers.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            const next = capturingBrokers.filter((_, i) => i !== idx);
                            form.setValue("capturing_brokers", next, { shouldValidate: true });
                          }}
                          aria-label={`Remover participante ${idx + 1}`}
                          className="p-1 text-muted-foreground hover:text-status-critical transition-colors focus:outline-none focus:ring-2 focus:ring-primary-500 rounded"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <Field label="Corretor" error={errors?.broker_id?.message}>
                        <select
                          {...form.register(`capturing_brokers.${idx}.broker_id`)}
                          aria-label={`Corretor do participante ${idx + 1}`}
                          className="w-full px-3 py-2.5 rounded-lg border border-border bg-card text-sm"
                        >
                          <option value="">Selecione…</option>
                          {agents.map(a => (
                            <option key={a.id} value={a.id}>{a.name}</option>
                          ))}
                        </select>
                      </Field>
                      <Field
                        label="Tipo de corretagem"
                        error={errors?.brokerage_type?.message}
                        hint={BROKERAGE_TYPE_HINT[tipoAtual]}
                      >
                        <select
                          {...form.register(`capturing_brokers.${idx}.brokerage_type`)}
                          aria-label={`Tipo de corretagem do participante ${idx + 1}`}
                          className="w-full px-3 py-2.5 rounded-lg border border-border bg-card text-sm"
                        >
                          {BROKERAGE_TYPES.map(t => (
                            <option key={t} value={t}>{BROKERAGE_TYPE_LABELS[t]}</option>
                          ))}
                        </select>
                      </Field>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <Field label="Comissão (%)" error={errors?.commission_pct?.message}>
                        <div className="relative">
                          <input
                            type="number"
                            step="0.5"
                            min={0}
                            max={100}
                            inputMode="decimal"
                            {...form.register(`capturing_brokers.${idx}.commission_pct`, { valueAsNumber: true })}
                            aria-label={`Percentual de comissão do participante ${idx + 1}`}
                            placeholder="0"
                            className="w-full pr-9 px-3 py-2.5 rounded-lg border border-border bg-card text-sm focus:ring-2 focus:ring-primary/30 focus:outline-none"
                          />
                          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted-foreground">%</span>
                        </div>
                      </Field>
                      <Field label="CRECI (opcional)" error={undefined}>
                        <input
                          {...form.register(`capturing_brokers.${idx}.creci`)}
                          type="text"
                          placeholder="Ex.: CRECI-SP 12345"
                          className="w-full px-3 py-2.5 rounded-lg border border-border bg-card text-sm focus:ring-2 focus:ring-primary/30 focus:outline-none"
                        />
                      </Field>
                    </div>
                  </div>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  const next = [
                    ...capturingBrokers,
                    { broker_id: "", brokerage_type: "atendimento" as BrokerageType, commission_pct: 0, creci: "" },
                  ];
                  form.setValue("capturing_brokers", next, { shouldValidate: false });
                }}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg border-2 border-dashed border-border text-sm font-medium text-muted-foreground hover:border-primary-300 hover:text-primary-700 transition-colors focus:outline-none focus:ring-2 focus:ring-primary-500"
              >
                <Plus className="w-4 h-4" aria-hidden="true" /> Adicionar participante
              </button>
              {/* Resumo do total de comissão. Não bloqueia o submit — apenas
                  alerta visualmente quando ≠ 100% para que o usuário ajuste. */}
              <div
                role="status"
                aria-live="polite"
                className={clsx(
                  "rounded-lg border px-3 py-2 flex items-center justify-between text-sm",
                  Math.abs(totalCommission - 100) < 0.01
                    ? "border-status-ok/30 bg-status-ok-soft text-status-ok"
                    : "border-status-warning/30 bg-status-warning-soft text-status-warning",
                )}
              >
                <span className="font-medium">Total de comissão</span>
                <span className="font-bold">
                  {totalCommission.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%
                  {Math.abs(totalCommission - 100) >= 0.01 && (
                    <span className="ml-2 font-normal">
                      (recomendado 100%)
                    </span>
                  )}
                </span>
              </div>
            </section>
          )}
        </div>

        {/* Footer fixo */}
        <div className="flex-none flex items-center justify-between px-6 py-4 border-t border-border bg-card">
          <button
            type="button"
            onClick={goPrev}
            disabled={submitting}
            className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-muted-foreground hover:text-foreground rounded-lg hover:bg-muted transition-colors disabled:opacity-50"
          >
            {step === 1 ? <X className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
            {step === 1 ? "Cancelar" : "Voltar"}
          </button>
          {step < TOTAL_STEPS ? (
            <button
              type="button"
              onClick={goNext}
              disabled={submitting}
              className="flex items-center gap-2 px-5 py-2 text-sm font-medium rounded-lg bg-primary-600 text-white hover:bg-primary-700 transition-colors shadow-sm disabled:opacity-50"
            >
              Próximo <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={submitting}
              className="flex items-center gap-2 px-5 py-2 text-sm font-medium rounded-lg bg-primary-600 text-white hover:bg-primary-700 transition-colors shadow-sm disabled:opacity-50"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              Registrar Captação
            </button>
          )}
        </div>
      </form>
    </ExpandableSidePanel>
  );
}

function SectionTitle({ icon: Icon, title, subtitle }: { icon: typeof Briefcase; title: string; subtitle?: string }) {
  return (
    <div>
      <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
        <Icon className="w-4 h-4 text-primary-600" /> {title}
      </h3>
      {subtitle && <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>}
    </div>
  );
}

function Field({ label, error, children, hint }: { label: string; error?: string; children: React.ReactNode; hint?: string }) {
  return (
    <div>
      <label className="block text-xs font-bold text-muted-foreground uppercase tracking-wide mb-1">
        {label}
      </label>
      {children}
      {hint && !error && <p className="text-xs text-muted-foreground mt-1">{hint}</p>}
      <FieldError error={error} />
    </div>
  );
}

function FieldError({ error }: { error?: string }) {
  if (!error) return null;
  return <p className="text-xs text-status-critical mt-1">{error}</p>;
}
