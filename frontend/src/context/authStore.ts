import { create } from "zustand";
import { setAccessToken, authApi } from "../api/client";

export type UserRole = "admin" | "doctor" | "nurse" | "radiologist" | "surgeon" | "pharmacist";

export interface CurrentUser {
  id: string;
  employeeId: string;
  name: string;
  email: string;
  role: UserRole;
  department: string;
  mfaEnabled: boolean;
  lastLoginAt: string | null;
}

interface AuthState {
  user: CurrentUser | null;
  isAuthenticated: boolean;
  mfaPending: boolean;
  mfaToken: string | null;
  isLoading: boolean;

  login: (employeeId: string, password: string) => Promise<{ mfaRequired: boolean }>;
  verifyMfa: (code: string) => Promise<void>;
  logout: () => Promise<void>;
  loadMe: () => Promise<void>;
  setLoading: (v: boolean) => void;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  isAuthenticated: false,
  mfaPending: false,
  mfaToken: null,
  isLoading: true,

  login: async (employeeId, password) => {
    const { data } = await authApi.login({ employee_id: employeeId, password });

    if (data.mfa_required) {
      set({ mfaPending: true, mfaToken: data.mfa_token });
      setAccessToken(data.mfa_token); // temp token for /mfa-verify call
      return { mfaRequired: true };
    }

    setAccessToken(data.access_token);
    await get().loadMe();
    return { mfaRequired: false };
  },

  verifyMfa: async (code) => {
    const { data } = await authApi.mfaVerify(code);
    setAccessToken(data.access_token);
    set({ mfaPending: false, mfaToken: null });
    await get().loadMe();
  },

  logout: async () => {
    try { await authApi.logout(); } catch {}
    setAccessToken(null);
    set({ user: null, isAuthenticated: false, mfaPending: false });
  },

  loadMe: async () => {
    try {
      const { data } = await authApi.me();
      set({ user: data, isAuthenticated: true, isLoading: false });
    } catch {
      set({ user: null, isAuthenticated: false, isLoading: false });
    }
  },

  setLoading: (v) => set({ isLoading: v }),
}));
