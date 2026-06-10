'use client';

import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useState,
  useContext,
} from 'react';

import {
  clearAuthTokens,
  decodeToken,
  getAuthToken,
  getUserInfo,
  isAuthenticated,
  setAuthToken,
  setUserInfo,
} from '@/lib/auth';

import apiClient from '@/lib/api';
import { TIMEOUTS } from '@/lib/constants';

export const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isSessionExpiring, setIsSessionExpiring] = useState(false);

  // Initialize auth from stored token
  useEffect(() => {
    const initializeAuth = () => {
      const token = getAuthToken();

      if (token && isAuthenticated()) {
        const userData = getUserInfo();

        if (userData) {
          setUser(userData);
        }
      }

      setIsLoading(false);
    };

    initializeAuth();
  }, []);

  // Session timeout warning - 30 minutes
  useEffect(() => {
    if (!user || !isAuthenticated()) return;

    const warningTimer = setTimeout(() => {
      setIsSessionExpiring(true);
    }, TIMEOUTS.SESSION_TIMEOUT - 5 * 60 * 1000);

    const logoutTimer = setTimeout(() => {
      logout();
    }, TIMEOUTS.SESSION_TIMEOUT);

    return () => {
      clearTimeout(warningTimer);
      clearTimeout(logoutTimer);
    };
  }, [user]);

  const login = useCallback(async (email, password) => {
    setIsLoading(true);
    setError(null);

    try {
      // Simulate API delay
      await new Promise(resolve => setTimeout(resolve, 1000));

      // Mock authentication - any valid email/password works for demo
      if (!email || !password) {
        throw new Error('Email and password are required');
      }

      if (password.length < 6) {
        throw new Error('Invalid credentials');
      }

      // Extract name from email or use default
      const nameParts = email.split('@')[0].split('.');
      const firstName = nameParts[0]?.charAt(0).toUpperCase() + nameParts[0]?.slice(1) || 'User';
      const lastName = nameParts[1]?.charAt(0).toUpperCase() + nameParts[1]?.slice(1) || 'Account';

      // Mock token generation
      const mockToken = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.' + 
        Buffer.from(JSON.stringify({ email, sub: Date.now() })).toString('base64') + 
        '.mock_signature_' + Date.now();

      const userData = {
        id: String(Date.now()),
        email,
        firstName,
        lastName,
        phone: '',
        role: 'patient',
        avatar: `https://ui-avatars.com/api/?name=${firstName}+${lastName}&background=random`,
      };

      setAuthToken(mockToken);
      setUserInfo(userData);
      setUser(userData);
      setIsSessionExpiring(false);

      return { success: true, user: userData };
    } catch (err) {
      const errorMessage = err.message || 'Login failed';
      setError(errorMessage);
      return { success: false, error: errorMessage };
    } finally {
      setIsLoading(false);
    }
  }, []);

  const register = useCallback(async (userData) => {
    setIsLoading(true);
    setError(null);

    try {
      // Simulate API delay
      await new Promise(resolve => setTimeout(resolve, 1000));

      // Validate required fields
      if (!userData.email || !userData.password || !userData.firstName || !userData.lastName) {
        throw new Error('All fields are required');
      }

      if (userData.password.length < 6) {
        throw new Error('Password must be at least 6 characters');
      }

      // Mock token generation
      const mockToken = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.' + 
        Buffer.from(JSON.stringify({ email: userData.email, sub: Date.now() })).toString('base64') + 
        '.mock_signature_' + Date.now();

      const newUser = {
        id: String(Date.now()),
        email: userData.email,
        firstName: userData.firstName,
        lastName: userData.lastName,
        phone: userData.phone || '',
        role: userData.role || 'patient',
        avatar: `https://ui-avatars.com/api/?name=${userData.firstName}+${userData.lastName}&background=random`,
        licenseNumber: userData.licenseNumber || null,
        hospitalName: userData.hospitalName || null,
      };

      setAuthToken(mockToken);
      setUserInfo(newUser);
      setUser(newUser);

      return { success: true, user: newUser };
    } catch (err) {
      const errorMessage = err.message || 'Registration failed';
      setError(errorMessage);
      return { success: false, error: errorMessage };
    } finally {
      setIsLoading(false);
    }
  }, []);

  const logout = useCallback(() => {
    clearAuthTokens();
    setUser(null);
    setError(null);
    setIsSessionExpiring(false);
  }, []);

  const updateUser = useCallback(
    (updatedData) => {
      const newUser = {
        ...user,
        ...updatedData,
      };

      setUserInfo(newUser);
      setUser(newUser);
    },
    [user]
  );

  const refreshSession = useCallback(() => {
    setIsSessionExpiring(false);
  }, []);

  const value = useMemo(
    () => ({
      user,
      isLoading,
      error,
      isSessionExpiring,
      isAuthenticated: user !== null && !!getAuthToken(),
      login,
      register,
      logout,
      updateUser,
      refreshSession,
    }),
    [
      user,
      isLoading,
      error,
      isSessionExpiring,
      login,
      register,
      logout,
      updateUser,
      refreshSession,
    ]
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  return useContext(AuthContext);
};