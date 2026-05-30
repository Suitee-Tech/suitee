import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { ContractDocument } from "./CRMContext";
import type {
  CreateDocumentDTO,
  UpdateDocumentDTO,
} from "../services/document.service";

type DocumentsContextValue = {
  documents: ContractDocument[];
  addDocument: (dto: CreateDocumentDTO) => Promise<void>;
  updateDocument: (id: string, updates: UpdateDocumentDTO) => Promise<void>;
  deleteDocument: (id: string) => Promise<void>;
  fetchDocumentsByContract: (contractId: string) => Promise<ContractDocument[]>;
  fetchDocuments: () => Promise<void>;
};

const DocumentsContext = createContext<DocumentsContextValue | null>(null);

export function DocumentsProvider({
  documents,
  addDocument,
  updateDocument,
  deleteDocument,
  fetchDocumentsByContract,
  fetchDocuments,
  children,
}: DocumentsContextValue & { children: ReactNode }) {
  const value = useMemo<DocumentsContextValue>(
    () => ({
      documents,
      addDocument,
      updateDocument,
      deleteDocument,
      fetchDocumentsByContract,
      fetchDocuments,
    }),
    [
      addDocument,
      deleteDocument,
      documents,
      fetchDocuments,
      fetchDocumentsByContract,
      updateDocument,
    ],
  );

  return <DocumentsContext.Provider value={value}>{children}</DocumentsContext.Provider>;
}

export function useDocumentsContext() {
  const ctx = useContext(DocumentsContext);
  if (!ctx) throw new Error("useDocumentsContext must be used within DocumentsProvider");
  return ctx;
}
