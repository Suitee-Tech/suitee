import { useAuth } from "../context/AuthContext";
import { DocumentViewerDialog as SharedDocumentViewerDialog, type DocumentViewerDialogProps } from "../../shared/components/DocumentViewerDialog";

export function DocumentViewerDialog(props: DocumentViewerDialogProps) {
  const { user } = useAuth();
  const fullName = (user?.fullname?.trim() || `${user?.firstname ?? ""} ${user?.lastname ?? ""}`.trim()) || "Operador";
  const superDocUser = props.superDocUser ?? {
    name: fullName,
    email: user?.email ?? "anon@suitee.com",
  };
  return <SharedDocumentViewerDialog {...props} superDocUser={superDocUser} />;
}
