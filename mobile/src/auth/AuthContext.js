import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, clearSession, refresh, saveSession, setSignedOutHandler, SecureStore } from '../api/client';

const Ctx = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(true);
  const signOutLocal = useCallback(() => setUser(null), []);
  useEffect(() => {
    setSignedOutHandler(signOutLocal);
    refresh().then((d) => setUser(d.user)).catch(() => {}).finally(() => setBooting(false));
  }, [signOutLocal]);
  const login = async (email, password) => {
    const r = await api.post('/auth/login', { email, password, client: 'mobile' });
    await saveSession(r.data.data);
    setUser(r.data.data.user);
  };
  const logout = async () => {
    try { const rt = await SecureStore.getItemAsync('ss_refresh_token'); await api.post('/auth/logout', { refreshToken: rt }); } catch { /* offline is fine */ }
    await clearSession(); setUser(null);
  };
  const value = useMemo(() => ({ user, booting, login, logout, can: (p) => Boolean(user?.permissions?.includes(p)) }), [user, booting]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export const useAuth = () => useContext(Ctx);
