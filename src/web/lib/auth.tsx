import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { forgetPushDevice } from "./push";
import { api, MFA_EVENT } from "./api";
import type { User } from "./types";
import { useI18n } from "./i18n";
import { MfaChallenge } from "../components/TwoFactor";

interface AuthState {
  user: User | null;
  loading: boolean;
  /** Password typed, authentication-app code still to type. */
  mfaPending: boolean;
  setUser: (u: User | null) => void;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [mfaPending, setMfaPending] = useState(false);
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
      const { user, mfaPending } = await api.get<{ user: User | null; mfaPending?: boolean }>("/auth/me");
      setUserState(user);
      setMfaPending(!user && !!mfaPending);
    } catch {
      setUserState(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    const onMfa = () => setMfaPending(true);
    window.addEventListener(MFA_EVENT, onMfa);
    return () => window.removeEventListener(MFA_EVENT, onMfa);
  }, []);

  const logout = useCallback(async () => {
    await forgetPushDevice();
    await api.post("/auth/logout");
    setUserState(null);
    setMfaPending(false);
  }, []);

  return (
    <Ctx.Provider value={{ user, loading, mfaPending, setUser, refresh, logout }}>
      {mfaPending ? <MfaChallenge onDone={refresh} onCancel={logout} /> : children}
    </Ctx.Provider>
  );
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error("AuthProvider missing");
  return v;
}
