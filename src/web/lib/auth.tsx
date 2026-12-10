import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { forgetPushDevice } from "./push";
import { api } from "./api";
import type { User } from "./types";
import { useI18n } from "./i18n";

interface AuthState {
  user: User | null;
  loading: boolean;
  setUser: (u: User | null) => void;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const { lang, setLang } = useI18n();

  const setUser = useCallback(
    (u: User | null) => {
      setUserState(u);
      if (u && u.language !== lang) setLang(u.language);
    },
    [lang, setLang],
  );

  const refresh = useCallback(async () => {
    try {
      const { user } = await api.get<{ user: User | null }>("/auth/me");
      setUserState(user);
    } catch {
      setUserState(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const logout = useCallback(async () => {
    await forgetPushDevice();
    await api.post("/auth/logout");
    setUserState(null);
  }, []);

  return <Ctx.Provider value={{ user, loading, setUser, refresh, logout }}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error("AuthProvider missing");
  return v;
}
