import { AuditTrailPanel as SharedAuditTrailPanel, type AuditTrailPanelProps } from "../../shared/components/AuditTrailPanel";
import { useAuditLogContext } from "../context/AuditLogContext";

export function AuditTrailPanel(props: Omit<AuditTrailPanelProps, "getAuditLog">) {
  const { getAuditLog } = useAuditLogContext();
  return <SharedAuditTrailPanel {...props} getAuditLog={getAuditLog} />;
}

