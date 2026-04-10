import React from 'react';
import { useCan } from './usePermission';

interface CanProps {
  permission?: string;
  anyOf?: string[];
  fallback?: React.ReactNode;
  children: React.ReactNode;
}

export const Can: React.FC<CanProps> = ({ permission, anyOf, fallback = null, children }) => {
  const checkCan = useCan();

  const isAllowed = permission ? checkCan(permission, { anyOf }) : (anyOf ? checkCan('', { anyOf }) : false);

  if (isAllowed) {
    return <>{children}</>;
  }

  return <>{fallback}</>;
};
