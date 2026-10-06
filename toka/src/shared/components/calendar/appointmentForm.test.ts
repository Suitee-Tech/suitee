import { describe, expect, it } from "vitest";
import type { Appointment } from "../../data";
import {
  EMPTY_APPOINTMENT_FORM,
  appointmentFormFrom,
  suggestedAppointmentTitle,
  validateAppointmentForm,
} from "./appointmentForm";

const base = { ...EMPTY_APPOINTMENT_FORM, title: "Visita — Maria Souza", client: "Maria Souza", date: "2030-01-10", time: "10:00", endTime: "11:00" };

const appointment = (over: Partial<Appointment> = {}): Appointment =>
  ({
    id: "apt-1",
    title: "Visita — Maria Souza",
    client: "Maria Souza",
    type: "Visita",
    date: "2030-01-10",
    time: "10:00",
    endTime: "11:00",
    location: "",
    status: "Pendente",
    priority: "Media",
    agentId: "agent-1",
    ...over,
  }) as Appointment;

describe("validateAppointmentForm", () => {
  it("aceita um compromisso completo", () => {
    expect(validateAppointmentForm(base)).toEqual([]);
  });

  it("exige título, cliente, data e hora com os mesmos nomes da agenda", () => {
    const errors = validateAppointmentForm({ ...EMPTY_APPOINTMENT_FORM, date: "", time: "" });
    expect(errors).toContain("Título");
    expect(errors).toContain("Cliente");
    expect(errors).toContain("Data");
    expect(errors).toContain("Hora");
  });

  it("não exige cliente em compromisso privado", () => {
    expect(validateAppointmentForm({ ...base, visibility: "private", client: "" })).toEqual([]);
  });

  it("recusa horário de fim anterior ao início", () => {
    expect(validateAppointmentForm({ ...base, time: "11:00", endTime: "10:00" })).toContain(
      "Horário de fim deve ser posterior ao início",
    );
  });

  it("recusa agendar no passado, mas permite corrigir um compromisso que já começou", () => {
    const now = new Date("2030-01-10T12:00:00");
    const past = { ...base, date: "2030-01-10", time: "09:00", endTime: "10:00" };
    expect(validateAppointmentForm(past, { now })).toContain("Não é possível agendar no passado");
    // Mesmo horário do compromisso original: o operador está salvando o registro.
    const original = appointment({ date: "2030-01-10", time: "09:00", endTime: "10:00" });
    expect(validateAppointmentForm(past, { now, editing: original })).toEqual([]);
  });
});

describe("appointmentFormFrom", () => {
  it("carrega o compromisso existente no formulário", () => {
    const form = appointmentFormFrom(appointment({ location: "Rua das Flores, 100", notes: "levar chave" }));
    expect(form.title).toBe("Visita — Maria Souza");
    expect(form.date).toBe("2030-01-10");
    expect(form.time).toBe("10:00");
    expect(form.location).toBe("Rua das Flores, 100");
    expect(form.notes).toBe("levar chave");
    expect(form.visibility).toBe("team");
  });

  it("trata campos ausentes sem quebrar", () => {
    const form = appointmentFormFrom({ id: "x", type: "Visita", status: "Pendente", priority: "Media", date: "2030-01-10", time: "10:00" } as Appointment);
    expect(form.client).toBe("");
    expect(form.reminder).toBe(30);
    expect(form.visibility).toBe("team");
  });
});

describe("suggestedAppointmentTitle", () => {
  it("junta o tipo com o nome do lead", () => {
    expect(suggestedAppointmentTitle("Visita", "Maria Souza")).toBe("Visita — Maria Souza");
    expect(suggestedAppointmentTitle("Ligacao", "  ")).toBe("Ligacao");
  });
});
