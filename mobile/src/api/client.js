import axios from 'axios';
import { Platform } from 'react-native';
import * as SecureStoreNative from 'expo-secure-store';

// On Android the refresh token goes to SecureStore (Keystore). The web preview (expo start --web) has no
// SecureStore, so it falls back to localStorage; that is for quick previews only.
const SecureStore = Platform.OS === 'web' ? {
  getItemAsync: async (k) => globalThis.localStorage?.getItem(k) ?? null,
  setItemAsync: async (k, v) => globalThis.localStorage?.setItem(k, v),
  deleteItemAsync: async (k) => globalThis.localStorage?.removeItem(k),
} : SecureStoreNative;
export { SecureStore };

// Clients only ever talk to the Node API (never FastAPI or MongoDB).
export const API_URL = process.env.EXPO_PUBLIC_API_URL || 'http://10.0.2.2:4000/api/v1';
const REFRESH_KEY = 'ss_refresh_token';

export const api = axios.create({ baseURL: API_URL, timeout: 20000 });
let accessToken = null;
let onSignedOut = () => {};
export const setSignedOutHandler = (fn) => { onSignedOut = fn; };

api.interceptors.request.use((cfg) => { if (accessToken) cfg.headers.Authorization = `Bearer ${accessToken}`; return cfg; });

// Refresh token lives in the device's secure storage (Android Keystore), never in plain storage.
export async function saveSession({ accessToken: a, refreshToken }) {
  accessToken = a;
  if (refreshToken) await SecureStore.setItemAsync(REFRESH_KEY, refreshToken);
}
export async function clearSession() {
  accessToken = null;
  await SecureStore.deleteItemAsync(REFRESH_KEY);
}
let refreshing = null;
export function refresh() {
  if (!refreshing) {
    refreshing = (async () => {
      const rt = await SecureStore.getItemAsync(REFRESH_KEY);
      if (!rt) throw new Error('no session');
      const r = await axios.post(`${API_URL}/auth/refresh`, { refreshToken: rt }, { timeout: 15000 });
      await saveSession(r.data.data);
      return r.data.data;
    })().finally(() => { refreshing = null; });
  }
  return refreshing;
}

api.interceptors.response.use((r) => r, async (error) => {
  const original = error.config;
  if (error.response?.status === 401 && !original._retried && !original.url.startsWith('/auth/')) {
    original._retried = true;
    try { await refresh(); return api(original); } catch (e) {
      // Sign out only when the server rejected the refresh token. A dropped network during refresh keeps the
      // session, so the user is not logged out for going through a dead zone.
      const rejected = e?.message === 'no session' || [400, 401, 403].includes(e?.response?.status);
      if (rejected) { await clearSession(); onSignedOut(); }
    }
  }
  return Promise.reject(error);
});

export const getData = (url, params) => api.get(url, { params }).then((r) => r.data.data);
export const getFull = (url, params) => api.get(url, { params }).then((r) => r.data);
export const post = (url, body) => api.post(url, body).then((r) => r.data.data);
export const errorMessage = (e) => e?.response?.data?.error?.message
  || (e?.message?.includes('Network') || e?.code === 'ECONNABORTED' ? 'Cannot reach the server. Check your connection and try again.' : e?.message) || 'Something went wrong.';
export const newKey = () => `${Date.now()}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}`;
