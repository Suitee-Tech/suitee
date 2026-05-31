import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { Inspection, CreateInspectionDTO, UpdateInspectionDTO } from "../services/inspection.service";

type InspectionsContextValue = {
  inspections: Inspection[];
  addInspection: (data: CreateInspectionDTO) => Promise<void>;
  updateInspection: (id: string, data: UpdateInspectionDTO) => Promise<void>;
  deleteInspection: (id: string) => Promise<void>;
};

const InspectionsContext = createContext<InspectionsContextValue | null>(null);

export function InspectionsProvider({
  inspections,
  addInspection,
  updateInspection,
  deleteInspection,
  children,
}: InspectionsContextValue & { children: ReactNode }) {
  const value = useMemo<InspectionsContextValue>(
    () => ({
      inspections,
      addInspection,
      updateInspection,
      deleteInspection,
    }),
    [addInspection, deleteInspection, inspections, updateInspection],
  );

  return <InspectionsContext.Provider value={value}>{children}</InspectionsContext.Provider>;
}

export function useInspectionsContext() {
  const ctx = useContext(InspectionsContext);
  if (!ctx) throw new Error("useInspectionsContext must be used within InspectionsProvider");
  return ctx;
}
