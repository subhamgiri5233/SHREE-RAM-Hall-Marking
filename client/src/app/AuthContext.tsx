import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import {
  USER_ROLES,
  type Permission,
  type ShopSettingsDTO,
  type UserDTO,
} from '@shree-ram/shared';
import { api, attemptTokenRefresh, setAccessToken, setOnAuthExpired } from '@/lib/api';

interface AuthContextValue {
  user: UserDTO | null;
  settings: ShopSettingsDTO | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (payload: { usernameOrEmail: string; password: string; totpCode?: string }) => Promise<UserDTO>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  refreshSettings: () => Promise<void>;
  can: (permission: Permission) => boolean;
  isOwner: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserDTO | null>(null);
  const [settings, setSettings] = useState<ShopSettingsDTO | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const fetchSettings = useCallback(async () => {
    try {
      const res = await api.get('/settings');
      setSettings(res.data.data);
    } catch {
      // Non-fatal on boot
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    const res = await api.get('/auth/me');
    setUser(res.data.data);
  }, []);

  useEffect(() => {
    setOnAuthExpired(() => {
      setUser(null);
      setSettings(null);
    });

    let mounted = true;
    (async () => {
      try {
        const token = await attemptTokenRefresh();
        if (token && mounted) {
          const [meRes, settingsRes] = await Promise.all([
            api.get('/auth/me'),
            api.get('/settings'),
          ]);
          if (mounted) {
            setUser(meRes.data.data);
            setSettings(settingsRes.data.data);
          }
        }
      } catch {
        if (mounted) setUser(null);
      } finally {
        if (mounted) setIsLoading(false);
      }
    })();

    return () => {
      mounted = false;
    };
  }, []);

  const login = useCallback(
    async (payload: { usernameOrEmail: string; password: string; totpCode?: string }) => {
      const res = await api.post('/auth/login', payload);
      const { accessToken, csrfToken, user: loggedUser } = res.data.data;
      setAccessToken(accessToken, csrfToken ?? null);
      setUser(loggedUser);
      await fetchSettings();
      return loggedUser as UserDTO;
    },
    [fetchSettings],
  );

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      // Clear local session regardless
    }
    setAccessToken(null, null);
    setUser(null);
    setSettings(null);
  }, []);

  const can = useCallback(
    (permission: Permission) => {
      if (!user) return false;
      if (user.role === USER_ROLES.OWNER) return true;
      return user.permissions.includes(permission);
    },
    [user],
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        settings,
        isLoading,
        isAuthenticated: Boolean(user),
        login,
        logout,
        refreshProfile,
        refreshSettings: fetchSettings,
        can,
        isOwner: user?.role === USER_ROLES.OWNER,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
