'use client';

import React, { createContext, useContext, ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import {
  User,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { useFirebase, useUser, useDoc, useMemoFirebase } from '@/firebase';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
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
  wizard?: any;
}

interface AuthContextType {
  user: User | null;
  userProfile: UserProfile | null | undefined;
  isAuthenticated: boolean;
  isLoading: boolean;
  signup: (name: string, email: string, password: string) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const { user, isUserLoading } = useUser();
  const { auth, firestore } = useFirebase();
  const router = useRouter();
  const { toast } = useToast();

  const userDocRef = useMemoFirebase(() => {
    if (!user || !firestore) return null;
    return doc(firestore, 'users', user.uid);
  }, [user, firestore]);

  const { data: userProfile, isLoading: isProfileLoading } =
    useDoc<UserProfile>(userDocRef);

  const login = async (email: string, password: string): Promise<void> => {
    if (!auth) return;
    try {
      await signInWithEmailAndPassword(auth, email, password);
    } catch (error: any) {
      console.error('Login Error: ', error);
      toast({
        variant: 'destructive',
        title: 'Error al iniciar sesión',
        description: 'Credenciales inválidas. Por favor, inténtalo de nuevo.',
      });
      throw error; // Re-throw to be caught by the form
    }
  };

 const signup = async (
  name: string,
  email: string,
  password: string
): Promise<void> => {
  if (!auth || !firestore) return;
  try {
    console.log('📝 Creando usuario...');
    const userCredential = await createUserWithEmailAndPassword(
      auth,
      email,
      password
    );
    const newUser = userCredential.user;
    
    console.log('✅ Usuario autenticado creado:', newUser.uid);
    
    // Actualizar perfil de Auth
    await updateProfile(newUser, { displayName: name });
    console.log('✅ DisplayName actualizado');
    
    // Crear documento en Firestore
    const userRef = doc(firestore, 'users', newUser.uid);
    await setDoc(userRef, {
      id: newUser.uid,
      email: newUser.email,
      name: name,
      companyIds: [],
      activeCompanyId: null,
      role: null,
      createdAt: serverTimestamp(),
      status: 'active',
    });
    
    console.log('✅ Perfil creado en Firestore');
    
  } catch (error: any) {
    console.error('❌ Signup Error: ', error);
    toast({
      variant: 'destructive',
      title: 'Error en el registro',
      description:
        'No se pudo crear la cuenta. Puede que el correo ya esté en uso.',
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
