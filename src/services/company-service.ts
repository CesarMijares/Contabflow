'use client';

import { getFunctions, httpsCallable } from 'firebase/functions';
import { initializeFirebase } from '@/firebase/init';
import { doc, setDoc } from 'firebase/firestore';


// Función auxiliar para obtener la instancia de Firebase Functions.
// Es importante asegurarse de que la región ('us-central1') sea correcta.
function getFirebaseFunctions() {
  const { firebaseApp } = initializeFirebase();
  return getFunctions(firebaseApp, 'us-central1'); // Especifica la región si es necesario
}

/**
 * Guarda el progreso del usuario en el asistente de creación de empresa.
 * Esta función se llama en cada paso del "wizard" para persistir el estado.
 * @param step El número del paso actual que se está guardando.
 * @param payload Los datos recopilados en ese paso (ej: { companyName: 'Mi Empresa' }).
 */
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

interface CompanyData {
    companyName: string;
    country: string;
    currency: string;
    plan: string;
}

/**
 * Llama a la Cloud Function 'createCompany' para que el backend cree la empresa.
 * Esta es la forma segura y centralizada de realizar la operación.
 * @param companyData Los datos del formulario del asistente.
 * @returns Una promesa que resuelve con el ID de la nueva empresa.
 */
export async function createCompany(companyData: CompanyData) {
  const functions = getFirebaseFunctions();
  
  const callable = httpsCallable<CompanyData, { success: boolean; companyId: string }>(
    functions,
    'createCompany'
  );
  try {
    const result = await callable(companyData);
    return result.data;
  } catch (error: any) {
    console.error("Error al llamar a la función createCompany:", error);
    // Relanza el error original. La UI capturará este error
    // y mostrará el mensaje específico del backend en el 'toast'.
    throw error;
  }
}

/**
 * Orquesta la creación de una nueva empresa desde cero (usado en la página "Mis Empresas").
 * Primero guarda los datos mínimos necesarios y luego llama a la función principal 'createCompany'.
 * @param companyName El nombre de la nueva empresa.
 * @returns Una promesa que resuelve con el ID de la nueva empresa.
 */
export async function createNewCompany(companyName: string) {
  const wizardPayload = {
    companyName: companyName,
    country: 'EC', // Valor por defecto
    currency: 'USD', // Valor por defecto
    plan: 'trial', // Valor por defecto
  };

  // Llama a la función segura del backend directamente con los datos.
  return await createCompany(wizardPayload);
}
