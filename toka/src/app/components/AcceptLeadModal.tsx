import { useAuth } from "../context/AuthContext";
import { AcceptLeadModal as SharedAcceptLeadModal } from "../../shared/components/AcceptLeadModal";

export function AcceptLeadModal() {
  const { user, isAuthenticated } = useAuth();
  return <SharedAcceptLeadModal userId={user?.id} isAuthenticated={isAuthenticated} />;
}
