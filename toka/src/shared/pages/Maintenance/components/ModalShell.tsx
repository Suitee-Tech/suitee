import React from "react";
import { X, Maximize2, Minimize2 } from "lucide-react";
import { clsx } from "clsx";
import { motion } from "motion/react";
import { Button } from "../../../ui/button";
import type { MaintenanceTicket } from "../../../services/maintenance.service";
import type { ModalState } from "../types";

interface ModalShellProps {
  activeModal: ModalState;
  isExpanded: boolean;
  toggleExpand: () => void;
  closeModal: () => void;
  modalMutationPending: boolean;
  selectedItem: MaintenanceTicket | null;
  children: React.ReactNode;
}

export function ModalHeader({
  title,
  icon,
  selectedItem,
  isExpanded,
  toggleExpand,
  closeModal,
  modalMutationPending,
}: {
  title: string;
  icon: React.ReactNode;
  selectedItem: MaintenanceTicket | null;
  isExpanded: boolean;
  toggleExpand: () => void;
  closeModal: () => void;
  modalMutationPending: boolean;
}) {
  return (
    <div className="px-6 py-4 border-b border-border flex items-start justify-between bg-card z-10">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-full bg-primary-50 flex items-center justify-center text-primary-600">
          {icon}
        </div>
        <div>
          <h2 className="text-xl font-bold text-foreground">{title}</h2>
          {selectedItem && (
            <p className="text-xs text-muted-foreground mt-0.5">{selectedItem.id} - {selectedItem.property_title}</p>
          )}
        </div>
      </div>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={toggleExpand}
          className={clsx(
            isExpanded && "text-primary-600 bg-primary-50 border-primary-200 hover:bg-primary-100 hover:text-primary-600"
          )}
          title={isExpanded ? "Recolher painel" : "Expandir painel"}
        >
          {isExpanded ? (
            <Minimize2 className="w-4 h-4" />
          ) : (
            <Maximize2 className="w-4 h-4" />
          )}
          <span className="hidden sm:inline">
            {isExpanded ? "Recolher" : "Expandir"}
          </span>
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={closeModal}
          disabled={modalMutationPending}
          className="size-8"
        >
          <X className="w-5 h-5" />
        </Button>
      </div>
    </div>
  );
}

export function ModalShell({
  activeModal,
  isExpanded,
  toggleExpand,
  closeModal,
  modalMutationPending,
  children,
}: ModalShellProps) {
  return (
    <>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={() => {
          if (!modalMutationPending) closeModal();
        }}
        className="fixed inset-0 bg-foreground/40 backdrop-blur-sm z-40"
      />
      <motion.div
        initial={{ x: '100%' }}
        animate={{ x: 0 }}
        exit={{ x: '100%' }}
        transition={{ type: "spring", damping: 25, stiffness: 200 }}
        className={clsx(
          "fixed inset-y-0 right-0 bg-card shadow-2xl z-50 flex flex-col border-l border-border transition-[max-width] duration-300 ease-in-out",
          isExpanded ? "w-full max-w-full" : (activeModal === 'chat' ? "w-full max-w-lg" : "w-full max-w-md")
        )}
      >
        {children}
      </motion.div>
    </>
  );
}
