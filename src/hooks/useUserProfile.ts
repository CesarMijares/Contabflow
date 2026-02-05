// src/hooks/useUserProfile.ts
import { useState, useEffect } from 'react';
import { User } from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';

interface UserProfile {
  uid: string;
  name: string;
  email: string;
  createdAt: string;
  updatedAt: string;
  role: string;
  status: string;
  // Agrega más campos según necesites
}

export function useUserProfile() {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const ensureUserProfile = async (user: User) => {
    try {
      const userRef = doc(db, 'users', user.uid);
      const userSnap = await getDoc(userRef);

      if (userSnap.exists()) {
        // El perfil ya existe
        setProfile(userSnap.data() as UserProfile);
      } else {
        // Crear perfil si no existe
        const newProfile: UserProfile = {
          uid: user.uid,
          name: user.displayName || 'Usuario',
          email: user.email || '',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          role: 'user',
          status: 'active',
        };

        await setDoc(userRef, newProfile);
        setProfile(newProfile);
        console.log('🆕 Perfil creado automáticamente');
      }
    } catch (err) {
      console.error('Error al verificar/crear perfil:', err);
      setError('Error al cargar el perfil de usuario');
    } finally {
      setLoading(false);
    }
  };

  const updateProfile = async (updates: Partial<UserProfile>) => {
    if (!auth.currentUser) return;

    try {
      const userRef = doc(db, 'users', auth.currentUser.uid);
      await setDoc(userRef, {
        ...updates,
        updatedAt: new Date().toISOString(),
      }, { merge: true });

      // Actualizar estado local
      setProfile(prev => prev ? { ...prev, ...updates } : null);
    } catch (err) {
      console.error('Error al actualizar perfil:', err);
      throw err;
    }
  };

  return { profile, loading, error, ensureUserProfile, updateProfile };
}
