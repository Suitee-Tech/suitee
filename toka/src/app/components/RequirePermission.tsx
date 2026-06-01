import type { ReactNode } from "react";
import AccessDenied from "../pages/AccessDenied";
import { RequirePermission as SharedRequirePermission } from "../../shared/components/RequirePermission";

interface RequirePermissionProps {
  permission: string;
  children: ReactNode;
}

export function RequirePermission({ permission, children }: RequirePermissionProps) {
  return (
    <SharedRequirePermission permission={permission} accessDeniedFallback={<AccessDenied />}>
      {children}
    </SharedRequirePermission>
  );
}
