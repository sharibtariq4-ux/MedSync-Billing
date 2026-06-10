'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useAuth } from './useAuth';

/**
 * Protected route wrapper - Redirects to login if not authenticated
 */
export const useProtectedRoute = (requiredRoles = null) => {
  const router = useRouter();
  const { user, isLoading, isAuthenticated } = useAuth();
  const [isAllowedRoute, setIsAllowedRoute] = useState(false);

  useEffect(() => {
    // While loading, don't make any decisions
    if (isLoading) {
      setIsAllowedRoute(false);
      return;
    }

    // If not authenticated, redirect to login
    if (!isAuthenticated || !user) {
      router.push('/login');
      setIsAllowedRoute(false);
      return;
    }

    // If user has required role, allow access
    if (requiredRoles) {
      const hasRequiredRole = requiredRoles.includes(user.role);
      if (!hasRequiredRole) {
        router.push('/unauthorized');
        setIsAllowedRoute(false);
        return;
      }
    }

    // User is authenticated and has required role
    setIsAllowedRoute(true);
  }, [isLoading, isAuthenticated, user, requiredRoles, router]);

  return { isLoading, isAllowed: isAllowedRoute };
};
