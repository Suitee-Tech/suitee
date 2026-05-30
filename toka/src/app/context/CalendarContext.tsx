import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { Appointment } from "../data";

type CalendarContextValue = {
  appointments: Appointment[];
  addAppointment: (apt: Omit<Appointment, "id" | "createdAt">) => Promise<void>;
  updateAppointment: (id: string, updates: Partial<Appointment>) => Promise<void>;
  deleteAppointment: (id: string) => Promise<void>;
};

const CalendarContext = createContext<CalendarContextValue | null>(null);

export function CalendarProvider({
  appointments,
  addAppointment,
  updateAppointment,
  deleteAppointment,
  children,
}: CalendarContextValue & { children: ReactNode }) {
  const value = useMemo<CalendarContextValue>(
    () => ({
      appointments,
      addAppointment,
      updateAppointment,
      deleteAppointment,
    }),
    [addAppointment, appointments, deleteAppointment, updateAppointment],
  );

  return <CalendarContext.Provider value={value}>{children}</CalendarContext.Provider>;
}

export function useCalendarContext() {
  const ctx = useContext(CalendarContext);
  if (!ctx) throw new Error("useCalendarContext must be used within CalendarProvider");
  return ctx;
}

