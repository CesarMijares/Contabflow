'use client'; 
import { initializeFirebase } from '@/firebase/init';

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
  
  const token = await user.getIdToken();
  
  try {
    console.log('🔵 Llamando a API /api/companies/create con:', companyData);
    
    const response = await fetch('/api/companies/create', {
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
    console.log('✅ Empresa creada exitosamente:', result);
    
    return result;
    
  } catch (error: any) {
    console.error("❌ Error al llamar a la API de crear empresa:", error);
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