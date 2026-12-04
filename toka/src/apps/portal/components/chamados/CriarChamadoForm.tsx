import { Button } from "../../../../shared/ui/button";
import { Input } from "../../../../shared/ui/input";
import { Textarea } from "../../../../shared/ui/textarea";
import { Card, CardContent } from "../../../../shared/ui/card";
import { NativeSelect } from "../../../../shared/ui/native-select";
import { toast } from "sonner";
import { type CreateTicketRequest, type CreateMaintenanceTicketRequest } from "../../services/portal.service";
import { type ChamadosTab } from "../../hooks/usePortalChamados";
import { PreviewGrid } from "./TicketCard";

interface CriarChamadoFormProps {
  tab: ChamadosTab;
  isSubmitting: boolean;
  form: CreateTicketRequest;
  setForm: React.Dispatch<React.SetStateAction<CreateTicketRequest>>;
  maintenanceForm: CreateMaintenanceTicketRequest;
  setMaintenanceForm: React.Dispatch<React.SetStateAction<CreateMaintenanceTicketRequest>>;
  maintenancePreviews: string[];
  onFileSelectMaintenance: (files: File[]) => void;
  onSubmit: () => void;
}

export function CriarChamadoForm({
  tab,
  isSubmitting,
  form,
  setForm,
  maintenanceForm,
  setMaintenanceForm,
  maintenancePreviews,
  onFileSelectMaintenance,
  onSubmit,
}: CriarChamadoFormProps) {
  const isMaintenanceMode = tab === "maintenance" || (tab === "all" && form.type === "maintenance");

  return (
    <Card className="mt-4">
      <CardContent className="p-5">
        {isMaintenanceMode ? (
          <>
            <div className="grid grid-cols-2 gap-3">
              {tab === "all" && (
                <NativeSelect
                  aria-label="Tipo de solicitação"
                  value={form.type}
                  onChange={(e) => setForm((p) => ({ ...p, type: e.target.value }))}
                  wrapperClassName="col-span-2"
                  className="h-11"
                >
                  <option value="support">Suporte</option>
                  <option value="billing">Financeiro</option>
                  <option value="documentation">Documentação</option>
                  <option value="maintenance">Manutenção</option>
                  <option value="general">Geral</option>
                </NativeSelect>
              )}
              <Input
                aria-label="Tipo de manutenção"
                value={maintenanceForm.type || ""}
                onChange={(e) => setMaintenanceForm((p) => ({ ...p, type: e.target.value }))}
                placeholder="Tipo (ex.: Hidráulica)"
                className="h-11"
              />
              <Input
                aria-label="Categoria de manutenção"
                value={maintenanceForm.category || ""}
                onChange={(e) => setMaintenanceForm((p) => ({ ...p, category: e.target.value }))}
                placeholder="Categoria (ex.: Banheiro)"
                className="h-11"
              />
              <NativeSelect
                aria-label="Prioridade da manutenção"
                value={maintenanceForm.priority || "Media"}
                onChange={(e) => setMaintenanceForm((p) => ({ ...p, priority: e.target.value }))}
                className="h-11"
              >
                <option value="Baixa">Baixa</option>
                <option value="Media">Média</option>
                <option value="Alta">Alta</option>
              </NativeSelect>
            </div>
            <Textarea
              aria-label="Descrição do problema"
              value={maintenanceForm.description}
              onChange={(e) => setMaintenanceForm((p) => ({ ...p, description: e.target.value }))}
              placeholder="Descreva o problema e, se possível, quando percebeu..."
              className="mt-3 min-h-[96px] resize-none"
            />
            <div className="mt-3">
              <input
                aria-label="Anexar fotos do problema"
                type="file"
                accept="image/*"
                multiple
                onChange={(e) => {
                  const all = Array.from(e.target.files || []);
                  const files = all.slice(0, 5);
                  if (all.length > 5) toast.error("Envie no máximo 5 fotos por solicitação.");
                  onFileSelectMaintenance(files);
                }}
                className="block w-full text-sm text-muted-foreground file:mr-3 file:rounded-xl file:border-0 file:bg-primary file:px-4 file:py-2 file:text-sm file:font-semibold file:text-primary-foreground"
              />
              {maintenancePreviews.length > 0 && <PreviewGrid previews={maintenancePreviews} />}
            </div>
          </>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              {tab === "all" ? (
                <NativeSelect
                  aria-label="Tipo de solicitação"
                  value={form.type}
                  onChange={(e) => setForm((p) => ({ ...p, type: e.target.value }))}
                  className="h-11"
                >
                  <option value="support">Suporte</option>
                  <option value="billing">Financeiro</option>
                  <option value="documentation">Documentação</option>
                  <option value="maintenance">Manutenção</option>
                  <option value="general">Geral</option>
                </NativeSelect>
              ) : (
                <div className="h-11 rounded-xl border border-input px-3 text-sm text-foreground bg-muted flex items-center">
                  {tab === "billing" ? "Financeiro" : "Suporte"}
                </div>
              )}
              <NativeSelect
                aria-label="Categoria da solicitação"
                value={form.category}
                onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
                className="h-11"
              >
                <option value="general">Geral</option>
                <option value="documentation">Documentação</option>
                <option value="billing">Cobrança</option>
                <option value="technical">Técnico</option>
              </NativeSelect>
              <NativeSelect
                aria-label="Prioridade da solicitação"
                value={form.priority}
                onChange={(e) => setForm((p) => ({ ...p, priority: e.target.value }))}
                className="h-11"
              >
                <option value="low">Baixa</option>
                <option value="medium">Média</option>
                <option value="high">Alta</option>
                <option value="urgent">Urgente</option>
              </NativeSelect>
            </div>

            <Input
              value={form.subject}
              onChange={(e) => setForm((p) => ({ ...p, subject: e.target.value }))}
              placeholder="Assunto"
              className="mt-3 h-11"
            />

            <Textarea
              value={form.description}
              onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
              placeholder="Descreva o problema..."
              className="mt-3 min-h-[96px] resize-none"
            />
          </>
        )}

        <Button type="button" onClick={onSubmit} disabled={isSubmitting} className="mt-4 w-full" size="lg">
          {isSubmitting ? "Enviando..." : isMaintenanceMode ? "Solicitar manutenção" : "Abrir chamado"}
        </Button>
      </CardContent>
    </Card>
  );
}
