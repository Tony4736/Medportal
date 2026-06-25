import axios, {
  AxiosInstance,
  InternalAxiosRequestConfig,
  AxiosResponse,
  AxiosError,
} from "axios";

const BASE_URL = import.meta.env.VITE_API_URL ?? "http://localhost:4000/api/v1";

// In-memory access token (never localStorage — XSS protection)
let accessToken: string | null = null;
let isRefreshing = false;
let refreshQueue: Array<(token: string | null) => void> = [];

export function setAccessToken(token: string | null): void {
  accessToken = token;
}
export function getAccessToken(): string | null {
  return accessToken;
}

const api: AxiosInstance = axios.create({
  baseURL: BASE_URL,
  withCredentials: true, // send HttpOnly refresh cookie
  timeout: 15_000,
  headers: { "Content-Type": "application/json" },
});

// ── Request interceptor — attach access token ─────────────────
api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;
  return config;
});

// ── Response interceptor — transparent token refresh ─────────
api.interceptors.response.use(
  (res: AxiosResponse) => res,
  async (error: AxiosError) => {
    const original = error.config as InternalAxiosRequestConfig & { _retry?: boolean };

    if (error.response?.status === 401 && !original._retry) {
      if (isRefreshing) {
        // Queue concurrent requests while refreshing
        return new Promise((resolve, reject) => {
          refreshQueue.push((token) => {
            if (!token) return reject(error);
            original.headers.Authorization = `Bearer ${token}`;
            resolve(api(original));
          });
        });
      }

      original._retry = true;
      isRefreshing = true;

      try {
        const { data } = await axios.post(
          `${BASE_URL}/auth/refresh`,
          {},
          { withCredentials: true }
        );
        const newToken: string = data.access_token;
        setAccessToken(newToken);
        refreshQueue.forEach((cb) => cb(newToken));
        refreshQueue = [];
        original.headers.Authorization = `Bearer ${newToken}`;
        return api(original);
      } catch {
        setAccessToken(null);
        refreshQueue.forEach((cb) => cb(null));
        refreshQueue = [];
        // Redirect to login
        window.location.href = "/login";
        return Promise.reject(error);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);

export default api;

// ── Typed API helpers ─────────────────────────────────────────
export const authApi = {
  login:     (data: { employee_id: string; password: string }) =>
               api.post("/auth/login", data),
  mfaVerify: (code: string) =>
               api.post("/auth/mfa-verify", { code }),
  logout:    () => api.post("/auth/logout"),
  me:        () => api.get("/users/me"),
};

export const patientsApi = {
  list:      (params?: Record<string, any>) => api.get("/patients", { params }),
  get:       (id: string)                   => api.get(`/patients/${id}`),
  create:    (data: any)                    => api.post("/patients", data),
  update:    (id: string, data: any)        => api.put(`/patients/${id}`, data),
  discharge: (id: string)                   => api.patch(`/patients/${id}/discharge`),
};

export const recordsApi = {
  list:   (patientId: string, type?: string) =>
            api.get(`/records/patient/${patientId}`, { params: { type } }),
  get:    (id: string)       => api.get(`/records/${id}`),
  create: (data: any)        => api.post("/records", data),
  update: (id: string, data: any) => api.put(`/records/${id}`, data),
};

export const accessApi = {
  grant:         (data: any)    => api.post("/access", data),
  revoke:        (id: string)   => api.delete(`/access/${id}`),
  listForPatient:(pid: string)  => api.get(`/access/patient/${pid}`),
};

export const messagesApi = {
  inbox:  ()                    => api.get("/messages"),
  get:    (id: string)          => api.get(`/messages/${id}`),
  send:   (data: any)           => api.post("/messages", data),
};

export const auditApi = {
  list: (params?: Record<string, any>) => api.get("/audit", { params }),
};

export const alertsApi = {
  list:    ()           => api.get("/alerts"),
  markRead:(id: string) => api.patch(`/alerts/${id}/read`),
  readAll: ()           => api.patch("/alerts/read-all"),
};

export const usersApi = {
  search: (params?: Record<string, any>) => api.get("/users/search", { params }),
};
