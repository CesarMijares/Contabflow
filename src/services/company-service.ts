<<<<<<< HEAD
'use client';
import { initializeFirebase } from '@/firebase/init';
import { doc, setDoc } from 'firebase/firestore';

export async function saveCompanyWizardStep(step: number, payload: any) {
  const { auth, firestore } = initializeFirebase();
  const user = auth.currentUser;
  
  if (!user) {
    throw new Error('Usuario no autenticado.');
  }
  
  const userRef = doc(firestore, 'users', user.uid);
  
  await setDoc(
    userRef,
    {
      wizard: {
        step: step,
        data: payload,
      },
    },
    { merge: true }
  );
  
  return { success: true };
}
=======
'use client'; 
import { initializeFirebase } from '@/firebase/init';
>>>>>>> bc9a8422f1bf8f5b84828ff968cc40a2c8cceb8c

interface CompanyData {
  companyName: string;
  country: string;
  currency: string;
  plan: string;
}

/**
 * Llama a la API Route de Next.js para crear la empresa
 */
export async function createCompany(companyData: CompanyData) {
  const { auth } = initializeFirebase();
  const user = auth.currentUser;
  
  if (!user) {
    throw new Error('Usuario no autenticado');
  }
  
<<<<<<< HEAD
  // Obtener el token de autenticación
  const token = await user.getIdToken();
  
  try {
    const response = await fetch('/api/company/create', {
=======
  const token = await user.getIdToken();
  
  try {
    console.log('🔵 Llamando a API /api/companies/create con:', companyData);
    
    const response = await fetch('/api/companies/create', {
>>>>>>> bc9a8422f1bf8f5b84828ff968cc40a2c8cceb8c
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      },
      body: JSON.stringify(companyData),
    });
    
    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(errorData.error || 'Error al crear la empresa');
    }
    
    const result = await response.json();
<<<<<<< HEAD
    return result;
    
  } catch (error: any) {
    console.error("Error al llamar a la API de crear empresa:", error);
=======
    console.log('✅ Empresa creada exitosamente:', result);
    
    return result;
    
  } catch (error: any) {
    console.error("❌ Error al llamar a la API de crear empresa:", error);
>>>>>>> bc9a8422f1bf8f5b84828ff968cc40a2c8cceb8c
    throw error;
  }
}

export async function createNewCompany(companyName: string) {
  const wizardPayload = {
    companyName: companyName,
    country: 'EC',
    currency: 'USD',
    plan: 'trial',
  };
  
  return await createCompany(wizardPayload);
}