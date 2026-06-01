import { NotificationBell as SharedNotificationBell } from "../../shared/components/NotificationBell";
import { useAuth } from "../context/AuthContext";

export function NotificationBell() {
  const { user } = useAuth();
  return <SharedNotificationBell userId={user?.id} />;
}
