import React from 'react';
import { usePermissionsContext } from '../../lib/permissions/PermissionsContext';
import AccessDenied from '../pages/AccessDenied';

interface RequirePermissionProps {
  permission: string;
  children: React.ReactNode;
}

export const RequirePermission: React.FC<RequirePermissionProps> = ({ permission, children }) => {
  const { can, isLoading } = usePermissionsContext();

  if (isLoading) {
    return <div className="p-8 text-center text-muted-foreground">Carregando acessos...</div>;
  }

  if (!can(permission)) {
    return <AccessDenied />;
  }

  return <>{children}</>;
};
