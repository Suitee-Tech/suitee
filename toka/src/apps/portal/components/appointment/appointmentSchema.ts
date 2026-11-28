import { z } from "zod";
import { isAppointmentStartInPast, timeToMinutes } from "../AppointmentPickerDialog.utils";

export const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;

export const schema = z
  .object({
    date: z.date({ message: "Selecione uma data" }),
    startTime: z.string().min(1, "Informe o horário de início").regex(timeRegex, "Horário inválido"),
    endTime: z.string().min(1, "Informe o horário de término").regex(timeRegex, "Horário inválido"),
    note: z.string().max(500, "Use no máximo 500 caracteres").optional(),
  })
  .superRefine((values, context) => {
    const start = timeToMinutes(values.startTime);
    const end = timeToMinutes(values.endTime);

    if (start !== null && end !== null && end <= start) {
      context.addIssue({
        code: "custom",
        message: "O término precisa ser após o início",
        path: ["endTime"],
      });
    }

    if (values.date && start !== null && isAppointmentStartInPast(values.date, values.startTime)) {
      context.addIssue({
        code: "custom",
        message: "Escolha um horário futuro",
        path: ["startTime"],
      });
    }
  });

export type SubmissionState = "editing" | "success";
