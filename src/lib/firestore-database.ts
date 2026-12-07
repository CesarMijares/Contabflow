/** Formato de ID de base de Firestore: "(default)" o 4–63 caracteres en minúscula, número o guion. */
const ID_VALIDO = /^(\(default\)|[a-z][a-z0-9-]{2,61}[a-z0-9])$/;

/**
 * Base que usa la app. Si FIRESTORE_DATABASE_ID trae un valor mal escrito, se detiene en lugar
 * de caer en silencio a la base por defecto (que podría ser la dañada que se quiso evitar).
 */
export function firestoreDatabaseId(valor = process.env.FIRESTORE_DATABASE_ID) {
  const id = String(valor ?? '').trim();
  if (!id) return '(default)';
  if (!ID_VALIDO.test(id)) {
    throw new Error(`FIRESTORE_DATABASE_ID no es un ID de base válido: "${id}".`);
  }
  return id;
}
