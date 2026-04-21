'use client';

import React, { createContext, useContext, ReactNode } from 'react';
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
import { useFirebase, useUser, useDoc, useMemoFirebase } from '@/firebase';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { useToast } from '@/hooks/use-toast';

interface UserProfile {
  id: string;
  email: string;
  name: string;
  companyIds: string[];
  activeCompanyId: string | null;
  role: string | null;
  plan?: string;
  subscriptionStatus?: string;
  status: 'active' | 'inactive';
  wizard?: Record<string, unknown>;
}

interface AuthContextType {
  user: User | null;
  userProfile: UserProfile | null | undefined;
  isAuthenticated: boolean;
  isLoading: boolean;
  signup: (name: string, email: string, password: string) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

async function validateAuthorizedAccess(
  firestore: NonNullable<ReturnType<typeof useFirebase>['firestore']>,
  uid: string
) {
  const userRef = doc(firestore, 'users', uid);
  const userSnap = await getDoc(userRef);

  if (!userSnap.exists()) {
    return {
      ok: false as const,
      message: 'Tu cuenta no tiene un perfil autorizado en el sistema.',
    };
  }

  const profile = userSnap.data() as UserProfile;
  const companyIds = Array.isArray(profile.companyIds) ? profile.companyIds : [];
  const activeCompanyId = profile.activeCompanyId;

  if (!activeCompanyId || companyIds.length === 0 || !companyIds.includes(activeCompanyId)) {
    return {
      ok: false as const,
      message: 'Tu usuario no está asociado a una empresa activa. No tienes acceso al sistema.',
    };
  }

  const membershipRef = doc(firestore, 'companies', activeCompanyId, 'users', uid);
  const membershipSnap = await getDoc(membershipRef);

  if (!membershipSnap.exists()) {
    return {
      ok: false as const,
      message: 'Tu usuario no tiene membresía válida en la empresa activa.',
    };
  }

  return {
    ok: true as const,
    userRef,
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const { user, isUserLoading } = useUser();
  const { auth, firestore } = useFirebase();
  const router = useRouter();
  const { toast } = useToast();

  const userDocRef = useMemoFirebase(() => {
    if (!user || !firestore) return null;
    return doc(firestore, 'users', user.uid);
  }, [user, firestore]);

  const { data: userProfile, isLoading: isProfileLoading } = useDoc<UserProfile>(userDocRef);

  const login = async (email: string, password: string): Promise<void> => {
    if (!auth) return;

    try {
      await signInWithEmailAndPassword(auth, email, password);
    } catch (error: any) {
      console.error('Login Error:', error);
      toast({
        variant: 'destructive',
        title: 'Error al iniciar sesión',
        description: 'Credenciales inválidas. Por favor, inténtalo de nuevo.',
      });
      throw error;
    }
  };

  const loginWithGoogle = async (): Promise<void> => {
    if (!auth || !firestore) return;

    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });

      const result = await signInWithPopup(auth, provider);
      const googleUser = result.user;
      const access = await validateAuthorizedAccess(firestore, googleUser.uid);

      if (!access.ok) {
        await signOut(auth);
        throw new Error(access.message);
      }

      await updateDoc(access.userRef, {
        updatedAt: serverTimestamp(),
        lastLoginAt: serverTimestamp(),
      });
    } catch (error: any) {
      console.error('Google Login Error:', error);
      toast({
        variant: 'destructive',
        title: 'Error al iniciar sesión con Google',
        description:
          error.message || 'No se pudo completar la autenticación con Google.',
      });
      throw error;
    }
  };

  const signup = async (
    name: string,
    email: string,
    password: string
  ): Promise<void> => {
    if (!auth || !firestore) return;

    try {
      const userCredential = await createUserWithEmailAndPassword(auth, email, password);
      const newUser = userCredential.user;

      await updateProfile(newUser, { displayName: name });

      const userRef = doc(firestore, 'users', newUser.uid);
      await setDoc(userRef, {
        id: newUser.uid,
        email: newUser.email,
        name,
        companyIds: [],
        activeCompanyId: null,
        role: null,
        createdAt: serverTimestamp(),
        status: 'active',
      });
    } catch (error: any) {
      console.error('Signup Error:', error);
      toast({
        variant: 'destructive',
        title: 'Error en el registro',
        description: 'No se pudo crear la cuenta. Puede que el correo ya esté en uso.',
      });
      throw error;
    }
  };

  const logout = () => {
    if (!auth) return;
    signOut(auth).then(() => {
      router.replace('/login');
    });
  };

  const isAuthenticated = !!user;
  const isLoading = isUserLoading || (!!user && isProfileLoading);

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
