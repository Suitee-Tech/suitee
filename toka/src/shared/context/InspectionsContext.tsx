import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useAuth } from "./AuthContext";
import { usePermissionsContext } from "./PermissionsContext";
import { useDataChangeRefresh } from "../hooks/useDataChangeRefresh";
import { unwrapApiData } from "../services/api";
import { inspectionService, type CreateInspectionDTO, type Inspection, type UpdateInspectionDTO } from "../services/inspection.service";

type InspectionsContextValue = {
  inspections: Inspection[];
  addInspection: (data: CreateInspectionDTO) => Promise<void>;
  updateInspection: (id: string, data: UpdateInspectionDTO) => Promise<void>;
  deleteInspection: (id: string) => Promise<void>;
};

const InspectionsContext = createContext<InspectionsContextValue | null>(null);

export function InspectionsProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated, user } = useAuth();
  const { can, isLoading: permissionsLoading } = usePermissionsContext();

  const [inspections, setInspections] = useState<Inspection[]>([]);

  const fetchInspections = useCallback(async () => {
    try {
      const response = await inspectionService.getAll();
      const data = unwrapApiData<Inspection[]>(response);
      if (Array.isArray(data)) setInspections(data);
    } catch (error) {
      console.error("Erro ao buscar vistorias:", error);
    }
  }, []);

  const addInspection = useCallback(async (data: CreateInspectionDTO) => {
    try {
      const response = await inspectionService.create(data);
      const newInspection = unwrapApiData<Inspection>(response);
      setInspections((prev) => [newInspection, ...prev]);
      toast.success("Vistoria criada!");
    } catch (error) {
      console.error("Erro ao criar vistoria:", error);
      toast.error("Erro ao criar vistoria.");
    }
  }, []);

  const updateInspection = useCallback(async (id: string, data: UpdateInspectionDTO) => {
    try {
      const response = await inspectionService.update(id, data);
      const updated = unwrapApiData<Inspection>(response);
      setInspections((prev) => prev.map((i) => (i.id === id ? updated : i)));
      toast.success("Vistoria atualizada!");
    } catch (error) {
      console.error("Erro ao atualizar vistoria:", error);
      toast.error("Erro ao atualizar vistoria.");
    }
  }, []);

  const deleteInspection = useCallback(async (id: string) => {
    try {
      await inspectionService.delete(id);
      setInspections((prev) => prev.filter((i) => i.id !== id));
      toast.success("Vistoria removida.");
    } catch (error) {
      console.error("Erro ao remover vistoria:", error);
      toast.error("Erro ao remover vistoria.");
    }
  }, []);

  useDataChangeRefresh(["inspections"], fetchInspections, {
    enabled:
      isAuthenticated &&
      Boolean(user?.current_company_id || user?.companies?.[0]?.id) &&
      !permissionsLoading &&
      can("rentals:inspect"),
  });

  useEffect(() => {
    if (!isAuthenticated) {
      setInspections([]);
      return;
    }

    const companyId = user?.current_company_id || user?.companies?.[0]?.id;
    if (!companyId || permissionsLoading) return;

    setInspections([]);

    if (can("rentals:inspect")) {
      void fetchInspections();
    }
  }, [can, fetchInspections, isAuthenticated, permissionsLoading, user?.companies, user?.current_company_id]);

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
