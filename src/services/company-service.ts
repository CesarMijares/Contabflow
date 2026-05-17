'use client';

import { initializeFirebase } from '@/firebase/init';

export async function saveCompanyWizardStep(step: number, payload: any) {
  const { auth } = initializeFirebase();
  const user = auth.currentUser;

  if (!user) {
    throw new Error('Usuario no autenticado.');
  }

  const token = await user.getIdToken();

  const response = await fetch('/api/company/wizard', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ step, payload }),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => null);
    throw new Error(errorData?.error || 'No se pudo guardar el avance del asistente.');
  }

  return response.json();
}

interface CompanyData {
  companyName: string;
  legalName?: string;
  ruc?: string;
  country: string;
  currency: string;
  plan: string;
}

export async function createCompany(companyData: CompanyData) {
  const { auth } = initializeFirebase();
  const user = auth.currentUser;

  if (!user) {
    throw new Error('Usuario no autenticado');
  }

  try {
    const token = await user.getIdToken();

    const response = await fetch('/api/company/create', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(companyData),
    });

    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(errorData.error || 'Error al crear la empresa');
    }

    const result = await response.json();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('contabflow:user-profile-updated'));
    }
    return result;
  } catch (error) {
    console.error('Error al llamar a la API de crear empresa:', error);
    throw error;
  }
}

export async function createNewCompany(companyName: string) {
  return await createCompany({
    companyName,
    country: 'EC',
    currency: 'USD',
    plan: 'trial',
  });
}
