import axios from 'axios';

// Axios client: attaches the short-lived access token, and on 401 tries one silent refresh
// (refresh token lives in an httpOnly cookie) before sending the user back to sign-in.
export const api = axios.create({ baseURL: '/api/v1', withCredentials: true });

let accessToken = null;
let onSignedOut = () => {};
export const setAccessToken = (t) => { accessToken = t; };
export const setSignedOutHandler = (fn) => { onSignedOut = fn; };

api.interceptors.request.use((cfg) => {
  if (accessToken) cfg.headers.Authorization = `Bearer ${accessToken}`;
  return cfg;
});

let refreshing = null;
export function refreshSession() {
  if (!refreshing) {
    refreshing = axios.post('/api/v1/auth/refresh', {}, { withCredentials: true })
      .then((r) => { setAccessToken(r.data.data.accessToken); return r.data.data; })
      .finally(() => { refreshing = null; });
  }
  return refreshing;
}

api.interceptors.response.use((r) => r, async (error) => {
  const original = error.config;
  if (error.response?.status === 401 && !original._retried && !original.url.startsWith('/auth/')) {
    original._retried = true;
    try {
      await refreshSession();
      return api(original);
    } catch {
      onSignedOut();
    }
  }
  return Promise.reject(error);
});

/** Unwraps { success, data, meta }. */
export const get = (url, params) => api.get(url, { params }).then((r) => ({ data: r.data.data, meta: r.data.meta }));
export const getData = (url, params) => api.get(url, { params }).then((r) => r.data.data);
export const post = (url, body) => api.post(url, body).then((r) => r.data.data);
export const patch = (url, body) => api.patch(url, body).then((r) => r.data.data);

export const errorMessage = (e) => e?.response?.data?.error?.message
  || (e?.code === 'ERR_NETWORK' ? 'Cannot reach the server. Check your connection and try again.' : e?.message) || 'Something went wrong.';
export const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
