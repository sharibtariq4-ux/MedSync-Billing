import { jwtDecode } from 'jwt-decode';

/**
 * Store authentication token
 */
export const setAuthToken = (token, refreshToken = null) => {
  if (typeof window !== 'undefined') {
    localStorage.setItem('authToken', token);
    if (refreshToken) {
      localStorage.setItem('refreshToken', refreshToken);
    }
  }
};

/**
 * Get stored authentication token
 */
export const getAuthToken = () => {
  if (typeof window !== 'undefined') {
    return localStorage.getItem('authToken');
  }
  return null;
};

/**
 * Clear authentication tokens
 */
export const clearAuthTokens = () => {
  if (typeof window !== 'undefined') {
    localStorage.removeItem('authToken');
    localStorage.removeItem('refreshToken');
    localStorage.removeItem('user');
  }
};

/**
 * Decode JWT token and get user info
 */
export const decodeToken = (token) => {
  try {
    return jwtDecode(token);
  } catch (error) {
    console.error('Error decoding token:', error);
    return null;
  }
};

/**
 * Check if token is expired
 */
export const isTokenExpired = (token) => {
  try {
    const decoded = decodeToken(token);
    if (!decoded || !decoded.exp) return true;

    const expirationTime = decoded.exp * 1000;
    return Date.now() >= expirationTime;
  } catch (error) {
    return true;
  }
};

/**
 * Get remaining time for token (in seconds)
 */
export const getTokenTimeRemaining = (token) => {
  try {
    const decoded = decodeToken(token);
    if (!decoded || !decoded.exp) return 0;

    const expirationTime = decoded.exp * 1000;
    const remaining = (expirationTime - Date.now()) / 1000;
    return Math.max(0, remaining);
  } catch (error) {
    return 0;
  }
};

/**
 * Check if user is authenticated
 */
export const isAuthenticated = () => {
  const token = getAuthToken();
  return token && !isTokenExpired(token);
};

/**
 * Get user info from stored data or token
 */
export const getUserInfo = () => {
  if (typeof window !== 'undefined') {
    const userStr = localStorage.getItem('user');
    if (userStr) {
      try {
        return JSON.parse(userStr);
      } catch (error) {
        console.error('Error parsing user data:', error);
      }
    }

    const token = getAuthToken();
    if (token && !isTokenExpired(token)) {
      return decodeToken(token);
    }
  }
  return null;
};

/**
 * Store user info
 */
export const setUserInfo = (user) => {
  if (typeof window !== 'undefined') {
    localStorage.setItem('user', JSON.stringify(user));
  }
};

/**
 * Get user role
 */
export const getUserRole = () => {
  const user = getUserInfo();
  return user?.role || null;
};

/**
 * Check if user has specific role
 */
export const hasRole = (role) => {
  const userRole = getUserRole();
  if (Array.isArray(role)) {
    return role.includes(userRole);
  }
  return userRole === role;
};

/**
 * Check if user has any of the specified permissions
 */
export const hasPermission = (permissions) => {
  const user = getUserInfo();
  if (!user || !user.permissions) return false;

  if (Array.isArray(permissions)) {
    return permissions.some((perm) => user.permissions.includes(perm));
  }
  return user.permissions.includes(permissions);
};
