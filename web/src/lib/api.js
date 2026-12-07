const defaultHost = typeof window !== 'undefined' ? window.location.hostname : '127.0.0.1';
const API_BASE = process.env.NEXT_PUBLIC_API_URL || `http://${defaultHost}:5050/api/v1`;
const SOCKET_BASE = process.env.NEXT_PUBLIC_SOCKET_URL || `http://${defaultHost}:5050`;

const STORAGE_KEYS = {
  ACCESS_TOKEN: 'scos_access_token',
  REFRESH_TOKEN: 'scos_refresh_token',
  CLINIC_ID: 'scos_clinic_id',
  BRANCH_ID: 'scos_branch_id',
  USER: 'scos_user',
  THEME: 'scos_theme',
  LANG: 'scos_lang',
};

function getStored(key, fallback = null) {
  if (typeof window === 'undefined') return fallback;
  try {
    return window.localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function setStored(key, val) {
  if (typeof window === 'undefined') return;
  try {
    if (val === null || val === undefined) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, String(val));
  } catch {
    // ignore storage quota errors
  }
}

export class ApiError extends Error {
  constructor(message, status, code, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let _refreshInFlight = null;

async function tryRefreshAccessToken() {
  if (_refreshInFlight) return _refreshInFlight;
  const refreshToken = getStored(STORAGE_KEYS.REFRESH_TOKEN);
  if (!refreshToken) return false;
  _refreshInFlight = (async () => {
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success !== false && json.data?.access_token) {
        setStored(STORAGE_KEYS.ACCESS_TOKEN, json.data.access_token);
        if (json.data.refresh_token) {
          setStored(STORAGE_KEYS.REFRESH_TOKEN, json.data.refresh_token);
        }
        return true;
      }
      setStored(STORAGE_KEYS.ACCESS_TOKEN, null);
      setStored(STORAGE_KEYS.REFRESH_TOKEN, null);
      return false;
    } catch {
      return false;
    } finally {
      _refreshInFlight = null;
    }
  })();
  return _refreshInFlight;
}

async function apiRequest(path, { method = 'GET', body, headers = {}, clinicId, signal, isFormData = false, _retried = false } = {}) {
  const token = getStored(STORAGE_KEYS.ACCESS_TOKEN);
  const activeClinic = clinicId || getStored(STORAGE_KEYS.CLINIC_ID);
  const activeBranch = getStored(STORAGE_KEYS.BRANCH_ID);

  const reqHeaders = { ...headers };
  if (!isFormData) reqHeaders['Content-Type'] = 'application/json';
  if (token) reqHeaders.Authorization = `Bearer ${token}`;
  if (activeClinic) reqHeaders['X-Clinic-ID'] = activeClinic;
  if (activeBranch) reqHeaders['X-Branch-ID'] = activeBranch;

  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: reqHeaders,
      signal,
      body: isFormData ? body : body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (networkErr) {
    if (networkErr.name === 'AbortError') throw networkErr;
    throw new ApiError('Unable to reach Smart Clinic OS server. Check your connection.', 0, 'NETWORK_ERROR');
  }

  if (
    res.status === 401 &&
    !_retried &&
    !path.startsWith('/auth/refresh') &&
    !path.startsWith('/auth/login') &&
    !path.startsWith('/auth/verify-otp') &&
    getStored(STORAGE_KEYS.REFRESH_TOKEN)
  ) {
    const refreshed = await tryRefreshAccessToken();
    if (refreshed) {
      return apiRequest(path, { method, body, headers, clinicId, signal, isFormData, _retried: true });
    }
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/pdf') || contentType.includes('text/csv')) {
    if (!res.ok) throw new ApiError('File download failed', res.status, 'DOWNLOAD_ERROR');
    return res.blob();
  }

  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) {
    const errObj = json.error || {};
    throw new ApiError(errObj.message || `Request failed (${res.status})`, res.status, errObj.code || 'API_ERROR', errObj.details);
  }
  return json.data;
}

export const api = {
  base: API_BASE,
  socketBase: SOCKET_BASE,
  keys: STORAGE_KEYS,
  getStored,
  setStored,
  get: (path, opts) => apiRequest(path, { ...opts, method: 'GET' }),
  post: (path, body, opts) => apiRequest(path, { ...opts, method: 'POST', body }),
  put: (path, body, opts) => apiRequest(path, { ...opts, method: 'PUT', body }),
  patch: (path, body, opts) => apiRequest(path, { ...opts, method: 'PATCH', body }),
  del: (path, opts) => apiRequest(path, { ...opts, method: 'DELETE' }),
  upload: (path, formData, opts) => apiRequest(path, { ...opts, method: 'POST', body: formData, isFormData: true }),
  downloadBlob: async (path, filename) => {
    const blob = await apiRequest(path, { method: 'GET' });
    if (typeof window !== 'undefined') {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    }
    return true;
  },
};
