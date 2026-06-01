import type { ReactNode } from "react";
import { PermissionsProvider as SharedPermissionsProvider } from "../../shared/context/PermissionsContext";
import { useAuth } from "./AuthContext";
import { settingsService } from "../services/settings.service";

export {
  PermissionsContext,
  usePermissionsContext,
  type PermissionsPayload,
  type PermissionsUserLike,
} from "../../shared/context/PermissionsContext";

export function PermissionsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  return (
    <SharedPermissionsProvider user={user} getMyPermissions={settingsService.getMyPermissions}>
      {children}
    </SharedPermissionsProvider>
  );
}
