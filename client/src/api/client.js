import axios from 'axios';

const TOKEN_KEY = 'sp_token';

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

const api = axios.create({ baseURL: import.meta.env.VITE_API_URL || '/api' });

api.interceptors.request.use((config) => {
  const token = tokenStore.get();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// If the token expired or was revoked, drop it and send the user to the login page.
api.interceptors.response.use(
  (res) => res,
  (err) => {
    const isAuthCall = err.config?.url?.startsWith('/auth/login') || err.config?.url?.startsWith('/auth/register');
    if (err.response?.status === 401 && tokenStore.get() && !isAuthCall) {
      tokenStore.clear();
      window.location.assign('/login');
    }
    return Promise.reject(err);
  }
);

/** Human-readable message from an axios error. */
export function errorMessage(err) {
  if (err.response?.data?.error?.message) return err.response.data.error.message;
  if (err.code === 'ERR_NETWORK') return 'Cannot reach the server. Is the API running?';
  return err.message || 'Something went wrong';
}

/** Server validation errors as { fieldName: message }, for showing under form inputs. */
export function fieldErrors(err) {
  const details = err.response?.data?.error?.details;
  if (!Array.isArray(details)) return {};
  return Object.fromEntries(details.map((d) => [d.field, d.message]));
}

export default api;
