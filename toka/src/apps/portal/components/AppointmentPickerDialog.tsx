import { useMemo, useEffect } from "react";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { format } from "date-fns";

import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "../../../shared/ui/dialog";
import { Button } from "../../../shared/ui/button";
import { Calendar } from "../../../shared/ui/calendar";
import { Input } from "../../../shared/ui/input";
import { Textarea } from "../../../shared/ui/textarea";

export type AppointmentPickerValues = {
  date: Date;
  startTime: string;
  endTime: string;
  note?: string;
};

const timeToMinutes = (value: string) => {
  const match = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
};

const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;

const schema = z
  .object({
    date: z.date({ message: "Selecione uma data" }),
    startTime: z.string().min(1, "Informe o horário de início").regex(timeRegex, "Horário inválido"),
    endTime: z.string().min(1, "Informe o horário de término").regex(timeRegex, "Horário inválido"),
    note: z.string().optional(),
  })
  .refine(
    (v) => {
      const start = timeToMinutes(v.startTime);
      const end = timeToMinutes(v.endTime);
      if (start == null || end == null) return true;
      return end > start;
    },
    {
      message: "O término precisa ser após o início",
      path: ["endTime"],
    },
  )
  .refine(
    (v) => {
      if (!v.date || !v.startTime) return true;
      const [h, m] = v.startTime.split(":").map(Number);
      if (!Number.isFinite(h) || !Number.isFinite(m)) return true;
      const scheduled = new Date(v.date);
      scheduled.setHours(h, m, 0, 0);
      return scheduled > new Date();
    },
    {
      message: "Não é possível agendar no passado",
      path: ["startTime"],
    },
  );

export function AppointmentPickerDialog({
  open,
  onOpenChange,
  onSubmit,
  propertyLabel,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (values: AppointmentPickerValues) => void | Promise<void>;
  propertyLabel?: string;
}) {
  const defaultValues = useMemo(
    () => ({
      date: new Date(),
      startTime: "10:00",
      endTime: "11:00",
      note: "",
    }),
    [],
  );

  const {
    handleSubmit,
    formState: { errors, isSubmitting },
    setValue,
    watch,
    register,
  } = useForm<AppointmentPickerValues>({
    resolver: zodResolver(schema),
    defaultValues,
  });

  const date = watch("date");
  const startTime = watch("startTime");
  const endTime = watch("endTime");

  // Auto-preencher horário de fim = início + 1h como padrão
  useEffect(() => {
    if (!startTime) return;
    const [h, m] = startTime.split(":").map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return;
    const endH = (h + 1) % 24;
    const defaultEnd = `${String(endH).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
    setValue("endTime", defaultEnd, { shouldValidate: true });
  }, [startTime, setValue]);

  const isEndTimeInvalid = startTime && endTime && startTime >= endTime;

  const submit = async (values: AppointmentPickerValues) => {
    await onSubmit(values);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>Agendar visita</DialogTitle>
        </DialogHeader>

        {propertyLabel && <div className="text-sm text-muted-foreground">{propertyLabel}</div>}

        <div className="grid gap-4 py-4">
          <div className="grid gap-2">
            <div className="text-xs font-bold text-foreground/80">Data</div>
            <div className="rounded-xl border border-border bg-card p-2">
              <Calendar
                mode="single"
                selected={date}
                onSelect={(d) => {
                  if (!d) return;
                  setValue("date", d, { shouldValidate: true });
                }}
                disabled={(d) => d < new Date(new Date().setHours(0, 0, 0, 0))}
              />
            </div>
            {errors.date?.message && <div className="text-xs text-status-critical">{errors.date.message}</div>}
            <div className="text-caption text-muted-foreground">Selecionado: {date ? format(date, "dd/MM/yyyy") : "-"}</div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-2">
              <div className="text-xs font-bold text-foreground/80">Início</div>
              <Input type="time" {...register("startTime", { setValueAs: (v) => (typeof v === "string" ? v : "") })} />
              {errors.startTime?.message && <div className="text-xs text-status-critical">{errors.startTime.message}</div>}
            </div>

            <div className="grid gap-2">
              <div className="text-xs font-bold text-foreground/80">Término</div>
              <Input
                type="time"
                {...register("endTime", { setValueAs: (v) => (typeof v === "string" ? v : "") })}
                className={isEndTimeInvalid ? "border-destructive" : ""}
              />
              {errors.endTime?.message && <div className="text-xs text-status-critical">{errors.endTime.message}</div>}
            </div>
          </div>

          <div className="grid gap-2">
            <div className="text-xs font-bold text-foreground/80">Observações (opcional)</div>
            <Textarea placeholder="Alguma observação para a visita..." {...register("note")} />
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
            Cancelar
          </Button>
          <Button type="button" onClick={handleSubmit(submit)} disabled={isSubmitting}>
            {isSubmitting ? "Salvando..." : "Agendar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
