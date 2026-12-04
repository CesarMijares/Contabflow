/**
 * Comprueba que el servidor (FIREBASE_SERVICE_ACCOUNT) y el navegador
 * (NEXT_PUBLIC_FIREBASE_PROJECT_ID) apunten al MISMO proyecto de Firebase. Si en Preview quedan
 * mezclados el proyecto de pruebas (staging-contabflow) y el de producción, los tokens de login
 * no se validan y nada funciona. No expone ids: solo si coinciden y en qué entorno de Vercel corre.
 */
export function firebaseProjectsStatus() {
  let serverProject = '';
  try {
    serverProject = String(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}').project_id || '');
  } catch {
    serverProject = '';
  }
  const clientProject = String(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || '');
  return {
    configured: Boolean(serverProject && clientProject),
    match: Boolean(serverProject) && serverProject === clientProject,
    // Sin el id completo: basta para saber si Preview usa el proyecto de pruebas.
    isStaging: /staging/i.test(clientProject),
  };
}
