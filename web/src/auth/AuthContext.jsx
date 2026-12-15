import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, refreshSession, setAccessToken, setSignedOutHandler } from '../api/client';

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(true);
  const qc = useQueryClient();

  const clear = useCallback(() => { setAccessToken(null); setUser(null); qc.clear(); }, [qc]);

  useEffect(() => {
    setSignedOutHandler(clear);
    refreshSession().then((d) => setUser(d.user)).catch(() => {}).finally(() => setBooting(false));
  }, [clear]);

  const login = async (email, password) => {
    const r = await api.post('/auth/login', { email, password, client: 'web' });
    setAccessToken(r.data.data.accessToken);
    setUser(r.data.data.user);
    return r.data.data.user;
  };
  const logout = async () => { await api.post('/auth/logout').catch(() => {}); clear(); };

  const value = useMemo(() => ({
    user, booting, login, logout,
    can: (p) => Boolean(user?.permissions?.includes(p)),
    allLocations: user?.dataScope === 'all',
  }), [user, booting]);
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export const useAuth = () => useContext(AuthCtx);
