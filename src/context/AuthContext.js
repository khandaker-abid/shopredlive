'use client';

import { createContext, useContext, useState, useEffect } from 'react';
import { clearCache, installAuthFetch, setAuthToken } from '../lib/api';

const AuthContext = createContext();
const TOKEN_KEY = 'authToken';

// Install before any component effect can issue a backend request.
if (typeof window !== 'undefined') installAuthFetch();

export function useAuth() {
  return useContext(AuthContext);
}

// Reads exp from the token payload without verifying it; the server verifies.
function tokenIsLive(token) {
  if (typeof token !== 'string' || !token.includes('.')) return false;
  try {
    const encoded = token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(encoded));
    return typeof payload.exp === 'number' && payload.exp * 1000 > Date.now();
  } catch (error) {
    return false;
  }
}

function safeGet(key) {
  try { return localStorage.getItem(key); } catch (e) { return null; }
}

function safeSet(key, value) {
  try { localStorage.setItem(key, value); } catch (e) { /* storage unavailable */ }
}

function safeRemove(key) {
  try { localStorage.removeItem(key); } catch (e) { /* storage unavailable */ }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Restore a session only when both the user and a live token are stored.
    // Sessions saved before tokens existed are dropped so the user signs in again.
    const storedUser = safeGet('user');
    const storedToken = safeGet(TOKEN_KEY);
    if (storedUser && tokenIsLive(storedToken)) {
      try {
        setUser(JSON.parse(storedUser));
        setToken(storedToken);
        setAuthToken(storedToken);
      } catch (error) {
        console.error('Error parsing stored user:', error);
      }
    } else if (storedUser || storedToken) {
      safeRemove('user');
      safeRemove(TOKEN_KEY);
    }
    setLoading(false);
  }, []);

  // login(user, token): token is optional so callers that only refresh the
  // profile (e.g. after editing it) keep the current session token.
  const login = (userData, nextToken) => {
    setUser(userData);
    safeSet('user', JSON.stringify(userData));
    if (nextToken) {
      setToken(nextToken);
      setAuthToken(nextToken);
      safeSet(TOKEN_KEY, nextToken);
      clearCache();
    }
  };

  const logout = () => {
    setUser(null);
    setToken(null);
    setAuthToken(null);
    safeRemove('user');
    safeRemove(TOKEN_KEY);
    clearCache();
  };

  const value = {
    user,
    token,
    login,
    logout,
    loading
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}
