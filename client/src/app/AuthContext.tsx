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
import { api, attemptTokenRefreshWithUser, setAccessToken, setOnAuthExpired } from '@/lib/api';
import { getCookieValue } from '@/lib/utils';

// Non-sensitive UI hint (NOT a token/secret) so cross-origin browsers know whether to attempt
// the HttpOnly refresh cookie on page reload while letting logged-out visitors open /login in 0ms.
const SESSION_HINT_KEY = 'srhm_session_active';

function hasSessionHint(): boolean {
  try {
    if (typeof window !== 'undefined' && window.localStorage.getItem(SESSION_HINT_KEY) === '1') {
      return true;
    }
  } catch {
    // Ignore storage access errors (private mode, etc.)
  }
  return Boolean(getCookieValue('srhm_csrf'));
}

function setSessionHint(active: boolean): void {
  try {
    if (typeof window === 'undefined') return;
    if (active) window.localStorage.setItem(SESSION_HINT_KEY, '1');
    else window.localStorage.removeItem(SESSION_HINT_KEY);
  } catch {
    // Ignore storage access errors
  }
}

interface AuthContextValue {
  user: UserDTO | null;
  settings: ShopSettingsDTO | null;
  isLoading: boolean;
  isSlowBoot: boolean;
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
  const [isLoading, setIsLoading] = useState(() => hasSessionHint());
  const [isSlowBoot, setIsSlowBoot] = useState(false);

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
      setSessionHint(false);
      setUser(null);
      setSettings(null);
    });

    if (!hasSessionHint()) {
      // No session cookie or active-session hint: open Login Page instantaneously (0ms)
      // and warm up the API silently in the background.
      setIsLoading(false);
      void fetch('https://shree-ram-hall-marking.onrender.com/health', {
        mode: 'no-cors',
        cache: 'no-store',
      }).catch(() => {});
      return;
    }

    let mounted = true;
    const slowTimer = window.setTimeout(() => {
      if (mounted) setIsSlowBoot(true);
    }, 3500);

    (async () => {
      try {
        const refreshed = await attemptTokenRefreshWithUser();
        if (refreshed?.accessToken && mounted) {
          setSessionHint(true);
          if (refreshed.user) {
            setUser(refreshed.user as UserDTO);
            // Load shop settings without blocking the initial dashboard paint
            void fetchSettings();
          } else {
            const [meRes, settingsRes] = await Promise.all([
              api.get('/auth/me'),
              api.get('/settings'),
            ]);
            if (mounted) {
              setUser(meRes.data.data);
              setSettings(settingsRes.data.data);
            }
          }
        } else if (mounted) {
          setSessionHint(false);
          setUser(null);
        }
      } catch {
        if (mounted) {
          setSessionHint(false);
          setUser(null);
        }
      } finally {
        window.clearTimeout(slowTimer);
        if (mounted) {
          setIsSlowBoot(false);
          setIsLoading(false);
        }
      }
    })();

    return () => {
      mounted = false;
      window.clearTimeout(slowTimer);
    };
  }, [fetchSettings]);

  const login = useCallback(
    async (payload: { usernameOrEmail: string; password: string; totpCode?: string }) => {
      const res = await api.post('/auth/login', payload);
      const { accessToken, csrfToken, user: loggedUser } = res.data.data;
      setAccessToken(accessToken, csrfToken ?? null);
      setSessionHint(true);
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
    setSessionHint(false);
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
        isSlowBoot,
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
