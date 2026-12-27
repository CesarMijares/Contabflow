'use client';

import { LEGAL_DOCUMENTS } from '@/lib/legal';
import React, {
  createContext,
  useCallback,
  useContext,
  ReactNode,
  useEffect,
  useState,
} from 'react';
import { useRouter } from 'next/navigation';
import {
  User,
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { useFirebase, useUser } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import { loginUrlWithNext, markIntentionalLogout, safeNextPath } from '@/lib/safe-next';
import { requestVerificationEmail } from '@/lib/auth-email-client';

const USER_PROFILE_UPDATED_EVENT = 'contabflow:user-profile-updated';
const SESSION_ID_KEY = 'contabflow:session-id';
const SESSION_LOCATION_KEY = 'contabflow:session-location-requested';
const SESSION_LOCATION_LABEL = 'Ambato, Tungurahua, Ecuador';

interface UserProfile {
  id: string;
  email: string;
  name: string;
  companyIds: string[];
  activeCompanyId: string | null;
  role: string | null;
  plan?: string;
  subscriptionStatus?: string | null;
  planActivatedAt?: unknown;
  planExpiresAt?: unknown;
  status: 'active' | 'inactive';
  adminPanelAccess?: boolean;
  isAdmin?: boolean;
  isSuperAdmin?: boolean;
  wizard?: Record<string, unknown>;
  legalAcceptedVersion?: string | null;
  privacyAcceptedVersion?: string | null;
  legalAcceptedAt?: unknown;
}

interface AuthContextType {
  user: User | null;
  userProfile: UserProfile | null | undefined;
  isAuthenticated: boolean;
  isLoading: boolean;
  signup: (name: string, email: string, password: string) => Promise<void>;
  login: (email: string, password: string) => Promise<LoginAccess | null>;
  loginWithGoogle: () => Promise<LoginAccess | null>;
  logout: () => void;
  refreshUserProfile: () => Promise<UserProfile | null>;
}

/** Resultado del control de entrada (ver src/lib/login-gate.ts). */
export type LoginAccess = {
  mode: 'full' | 'onboarding' | 'renew';
  companyId: string | null;
  companyName: string | null;
  role: string | null;
  /** M-10: la sesión aún debe pasar el dos pasos. */
  mfaPending?: boolean;
};

/**
 * Ruta a la que va el usuario después de iniciar sesión: renovar si el plan venció; si no,
 * la página de la que venía (`next`, solo rutas internas) o el dashboard.
 */
export function routeAfterLogin(
  access: LoginAccess | null,
  next?: string | null,
  modo?: 'empresa' | 'contador'
) {
  if (access?.mode === 'renew') return '/pricing?motivo=renovar';
  // M-09: «Soy contador» entra a su estudio multi-empresa, no al dashboard.
  const destino =
    access?.mode === 'onboarding'
      ? '/dashboard'
      : (safeNextPath(next) ?? (modo === 'contador' ? '/estudio' : '/dashboard'));
  // M-10: compuerta de dos pasos en el propio login.
  if (access?.mfaPending) return `/dos-pasos?next=${encodeURIComponent(destino)}`;
  return destino;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

async function fetchProfileFromApi(user: User) {
  const token = await user.getIdToken();
  const response = await fetch('/api/auth/profile', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const result = await response.json().catch(() => null);

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    throw new Error(result?.error || 'No se pudo cargar el perfil de usuario.');
  }

  return (result?.profile ?? null) as UserProfile | null;
}

async function postProfileAction(user: User, body: Record<string, unknown>) {
  const token = await user.getIdToken();
  const response = await fetch('/api/auth/profile', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => null);

  if (!response.ok) {
    throw Object.assign(new Error(result?.error || 'No se pudo actualizar el perfil de usuario.'), {
      code: result?.code as string | undefined,
    });
  }

  return (result?.profile ?? null) as UserProfile | null;
}

async function markLogin(user: User) {
  const token = await user.getIdToken();
  const response = await fetch('/api/auth/profile', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'mark-login' }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    throw Object.assign(new Error(result?.error || 'No se pudo iniciar sesión.'), {
      code: result?.code as string | undefined,
    });
  }
  return {
    profile: (result?.profile ?? null) as UserProfile | null,
    access: (result?.access ?? null) as LoginAccess | null,
  };
}

function getClientSessionId() {
  if (typeof window === 'undefined') return null;
  const existing = window.localStorage.getItem(SESSION_ID_KEY);
  if (existing) return existing;

  return rotateClientSessionId();
}

function rotateClientSessionId() {
  if (typeof window === 'undefined') return null;
  const nextId =
    typeof window.crypto?.randomUUID === 'function'
      ? window.crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  window.localStorage.setItem(SESSION_ID_KEY, nextId);
  return nextId;
}

async function getBrowserLocationOnce() {
  if (typeof window === 'undefined' || !('geolocation' in navigator)) return null;
  if (window.sessionStorage.getItem(SESSION_LOCATION_KEY) === 'done') return null;
  window.sessionStorage.setItem(SESSION_LOCATION_KEY, 'done');

  return new Promise<Record<string, unknown> | null>((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracyMeters: position.coords.accuracy,
          label: SESSION_LOCATION_LABEL,
          capturedAt: new Date().toISOString(),
        });
      },
      () => resolve(null),
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 60000,
      }
    );
  });
}

async function postSecuritySession(user: User, body: Record<string, unknown>) {
  const token = await user.getIdToken();
  return fetch('/api/security/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

function installSessionFetchPatch() {
  if (typeof window === 'undefined') return;
  const scopedWindow = window as typeof window & {
    __contabflowFetchPatched?: boolean;
    __contabflowOriginalFetch?: typeof window.fetch;
  };
  if (scopedWindow.__contabflowFetchPatched) return;

  scopedWindow.__contabflowOriginalFetch = window.fetch.bind(window);
  scopedWindow.__contabflowFetchPatched = true;
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const isInternalApi =
      url.startsWith('/api/') ||
      (url.startsWith(window.location.origin) && new URL(url).pathname.startsWith('/api/'));

    if (!isInternalApi) {
      return scopedWindow.__contabflowOriginalFetch!(input, init);
    }

    const sessionId = getClientSessionId();
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (sessionId && !headers.has('x-contabflow-session-id')) {
      headers.set('x-contabflow-session-id', sessionId);
    }
    // M-14: id estable de este dispositivo para la confianza de 30 días.
    let deviceId = window.localStorage.getItem('contabflow-device-id');
    if (!deviceId) {
      deviceId =
        typeof window.crypto?.randomUUID === 'function'
          ? window.crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
      window.localStorage.setItem('contabflow-device-id', deviceId);
    }
    if (!headers.has('x-contabflow-device-id')) headers.set('x-contabflow-device-id', deviceId);

    const response = await scopedWindow.__contabflowOriginalFetch!(input, {
      ...init,
      headers,
    });

    // Verificación en dos pasos: el servidor pide el código (401 MFA_REQUIRED) o que se
    // active (403 MFA_ENROLL_REQUIRED). Se lleva al usuario a /dos-pasos y luego vuelve aquí.
    if ((response.status === 401 || response.status === 403) && !window.location.pathname.startsWith('/dos-pasos')) {
      const data = await response.clone().json().catch(() => null);
      if (data?.code === 'EMAIL_NOT_VERIFIED' && !window.location.pathname.startsWith('/verificar-correo')) {
        window.location.assign('/verificar-correo');
        return response;
      }
      if (data?.code === 'MFA_REQUIRED' || data?.code === 'MFA_ENROLL_REQUIRED') {
        const scoped = window as typeof window & { __contabflowMfaRedirect?: boolean };
        if (!scoped.__contabflowMfaRedirect) {
          scoped.__contabflowMfaRedirect = true;
          const back = `${window.location.pathname}${window.location.search}`;
          window.location.assign(`/dos-pasos?next=${encodeURIComponent(back)}`);
        }
        return response;
      }
    }

    // Si el servidor no reconoce la sesión (nunca se registró), se registra con un
    // heartbeat y se reintenta UNA vez. Las sesiones revocadas o expiradas no se reparan.
    const ensureSession = (window as typeof window & { __contabflowEnsureSession?: () => Promise<boolean> })
      .__contabflowEnsureSession;
    const bodyReusable = !init?.body || typeof init.body === 'string' || init.body instanceof FormData;
    if (response.status === 401 && ensureSession && bodyReusable && !(input instanceof Request)) {
      const data = await response.clone().json().catch(() => null);
      if (data?.error === 'Sesion no registrada.' && (await ensureSession())) {
        const retryHeaders = new Headers(init?.headers);
        const currentId = getClientSessionId();
        if (currentId) retryHeaders.set('x-contabflow-session-id', currentId);
        return scopedWindow.__contabflowOriginalFetch!(input, { ...init, headers: retryHeaders });
      }
    }

    return response;
  };
}

export function notifyUserProfileUpdated() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(USER_PROFILE_UPDATED_EVENT));
}

function FirebaseConnectionError({ error }: { error: Error }) {
  const message = error.message || 'No se pudo conectar con Firebase Auth.';
  const isNetworkError = message.includes('auth/network-request-failed');

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-lg rounded-[6px] border border-red-200 bg-white p-6 shadow-sm">
        <div className="mb-3 inline-flex rounded-[6px] bg-red-50 px-3 py-1 text-sm font-semibold text-red-700">
          Firebase Auth no disponible
        </div>
        <h1 className="text-2xl font-bold text-slate-950">
          No se pudo validar la sesion
        </h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          {isNetworkError
            ? 'Tu navegador no pudo comunicarse con Firebase. Revisa la conexion a internet, firewall, DNS o bloqueo hacia Google/Firebase.'
            : message}
        </p>
        <div className="mt-4 rounded-[6px] border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
          Detalle tecnico: {message}
        </div>
        <button
          type="button"
          className="mt-5 rounded-[3px] bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
          onClick={() => window.location.reload()}
        >
          Reintentar conexion
        </button>
      </div>
    </div>
  );
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const { user, isUserLoading, userError } = useUser();
  const { auth } = useFirebase();
  const router = useRouter();
  const { toast } = useToast();
  const [userProfile, setUserProfile] = useState<UserProfile | null | undefined>(undefined);
  const [isProfileLoading, setIsProfileLoading] = useState(false);

  useEffect(() => {
    installSessionFetchPatch();
  }, []);

  const refreshUserProfile = useCallback(async () => {
    if (!user) {
      setUserProfile(null);
      return null;
    }

    setIsProfileLoading(true);
    try {
      let profile = await fetchProfileFromApi(user);
      // H-01: si el registro se cortó después de crear la cuenta (red, servidor), la cuenta quedaba sin
      // perfil y sin salida. Se crea aquí; con Google la API sigue exigiendo registro o invitación.
      if (!profile && user.providerData.some((p) => p.providerId === 'password')) {
        profile = await postProfileAction(user, { action: 'create', name: user.displayName || '', email: user.email || '' }).catch(() => null);
      }
      setUserProfile(profile);
      return profile;
    } finally {
      setIsProfileLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (isUserLoading) return;

    if (!user) {
      setUserProfile(null);
      setIsProfileLoading(false);
      return;
    }

    void refreshUserProfile();
  }, [isUserLoading, refreshUserProfile, user]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handler = () => {
      void refreshUserProfile();
    };

    window.addEventListener(USER_PROFILE_UPDATED_EVENT, handler);
    return () => window.removeEventListener(USER_PROFILE_UPDATED_EVENT, handler);
  }, [refreshUserProfile]);

  useEffect(() => {
    if (!user) return;

    let cancelled = false;
    const heartbeat = async (requestLocation = false) => {
      let sessionId = getClientSessionId();
      if (!sessionId) return;

      const location = requestLocation ? await getBrowserLocationOnce() : null;
      let response = await postSecuritySession(user, {
        action: 'heartbeat',
        sessionId,
        locationLabel: SESSION_LOCATION_LABEL,
        location,
      }).catch(() => null);

      if (!cancelled && response?.status === 403) {
        sessionId = rotateClientSessionId();
        if (!sessionId) return;
        response = await postSecuritySession(user, {
          action: 'heartbeat',
          sessionId,
          locationLabel: SESSION_LOCATION_LABEL,
          location,
        }).catch(() => null);
      }

      if (!cancelled && response?.status === 403) {
        await signOut(auth).catch(() => undefined);
        setUserProfile(null);
        // Sesión revocada o vencida: al volver a entrar regresa a la misma página.
        router.replace(loginUrlWithNext(`${window.location.pathname}${window.location.search}`));
      }
    };

    const scoped = window as typeof window & { __contabflowEnsureSession?: () => Promise<boolean> };
    scoped.__contabflowEnsureSession = async () => {
      const sessionId = getClientSessionId();
      if (!sessionId) return false;
      const response = await postSecuritySession(user, {
        action: 'heartbeat',
        sessionId,
        locationLabel: SESSION_LOCATION_LABEL,
      }).catch(() => null);
      return Boolean(response?.ok);
    };

    void heartbeat(true);
    const intervalId = setInterval(() => {
      void heartbeat(false);
    }, 5 * 60 * 1000);
    const focusHandler = () => {
      void heartbeat(false);
    };
    const visibilityHandler = () => {
      if (document.visibilityState === 'visible') {
        void heartbeat(false);
      }
    };

    window.addEventListener('focus', focusHandler);
    document.addEventListener('visibilitychange', visibilityHandler);

    return () => {
      cancelled = true;
      delete scoped.__contabflowEnsureSession;
      if (intervalId) clearInterval(intervalId);
      window.removeEventListener('focus', focusHandler);
      document.removeEventListener('visibilitychange', visibilityHandler);
    };
  }, [auth, router, user]);

  const login = async (email: string, password: string): Promise<LoginAccess | null> => {
    if (!auth) return null;
    // Se rota el id ANTES de iniciar sesión: el heartbeat que dispara el cambio de
    // usuario registra así el id nuevo (antes registraba el viejo y las APIs
    // respondían "Sesion no registrada" hasta el siguiente heartbeat, 5 min después).
    rotateClientSessionId();
    const result = await signInWithEmailAndPassword(auth, email, password);
    try {
      const { profile, access } = await markLogin(result.user);
      setUserProfile(profile);
      return access;
    } catch (error: any) {
      if (error?.code === 'EMAIL_NOT_VERIFIED') {
        // Se reenvía el enlace de verificación por Resend (el servidor limita la frecuencia).
        await requestVerificationEmail(result.user).catch(() => undefined);
      }
      await signOut(auth).catch(() => undefined);
      throw error;
    }
  };

  const loginWithGoogle = async (): Promise<LoginAccess | null> => {
    if (!auth) return null;

    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });

      rotateClientSessionId();
      const result = await signInWithPopup(auth, provider);
      const { profile, access } = await markLogin(result.user);
      setUserProfile(profile);
      return access;
    } catch (error: any) {
      await signOut(auth).catch(() => undefined);
      if (error?.code !== 'NOT_REGISTERED') {
        toast({
          variant: 'destructive',
          title: 'Error al iniciar sesion con Google',
          description:
            error.message || 'No se pudo completar la autenticacion con Google.',
        });
      }
      throw error;
    }
  };

  const signup = async (
    name: string,
    email: string,
    password: string
  ): Promise<void> => {
    if (!auth) return;

    // Si falla, el formulario muestra el motivo.
    rotateClientSessionId();
    const userCredential = await createUserWithEmailAndPassword(auth, email, password);
    const newUser = userCredential.user;

    await updateProfile(newUser, { displayName: name });
    // Enlace de verificación: sin correo confirmado no se puede usar la app.
    await requestVerificationEmail(newUser).catch(() => undefined);

    const profile = await postProfileAction(newUser, {
      action: 'create',
      name,
      email: newUser.email || email,
      // M-04: la aceptación se marcó en el formulario de registro; el
      // servidor la guarda con fecha y versión vigente.
      termsVersion: LEGAL_DOCUMENTS.termsVersion,
      privacyVersion: LEGAL_DOCUMENTS.privacyVersion,
    });
    setUserProfile(profile);
  };

  const logout = () => {
    if (!auth) return;
    const sessionId = getClientSessionId();
    if (user && sessionId) {
      void postSecuritySession(user, { action: 'close', sessionId }).catch(() => undefined);
    }
    // H-12: cierre a propósito → /login sin «next». Se marca antes de cerrar la sesión para que el
    // guardia de rutas no agregue la página actual (eso es solo para sesiones vencidas).
    markIntentionalLogout();
    signOut(auth).then(() => {
      setUserProfile(null);
      router.replace('/login');
    });
  };

  const isAuthenticated = !!user;
  const isLoading = isUserLoading || (!!user && isProfileLoading);

  if (userError) {
    return <FirebaseConnectionError error={userError} />;
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        userProfile,
        isAuthenticated,
        isLoading,
        login,
        loginWithGoogle,
        signup,
        logout,
        refreshUserProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
