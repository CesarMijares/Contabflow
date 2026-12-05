/**
 * Compara dos bases de Firestore del mismo proyecto (la original y una restaurada) por
 * cantidad de documentos en cada colección y subcolección de empresas y usuarios.
 *
 * En Cloud Shell, con tu cuenta (credenciales por defecto de gcloud):
 *   npx tsx scripts/respaldos/comparar-bases.ts --proyecto staging-contabflow --origen "(default)" --copia restauracion-prueba
 *
 * Sale con código 1 si hay diferencias. Si la base original siguió recibiendo escrituras
 * después del respaldo, las diferencias en esas colecciones son esperables.
 */
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { diffInventories, inventoryDatabase, totalDocuments, type DatabaseLike } from '../../src/lib/backup-inventory';

function argumento(nombre: string) {
  const i = process.argv.indexOf(`--${nombre}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const proyecto = argumento('proyecto');
  const origen = argumento('origen') ?? '(default)';
  const copia = argumento('copia');
  if (!proyecto || !copia) {
    console.error('Uso: --proyecto <id> --origen "(default)" --copia <base-restaurada>');
    process.exit(2);
  }
  if (proyecto === 'ventafacil-i85em' && !process.argv.includes('--produccion')) {
    console.error('Es el proyecto de producción. Si de verdad quieres compararlo, agrega --produccion.');
    process.exit(2);
  }
  const app = initializeApp({ credential: applicationDefault(), projectId: proyecto });
  const [a, b] = await Promise.all([
    inventoryDatabase(getFirestore(app, origen) as unknown as DatabaseLike),
    inventoryDatabase(getFirestore(app, copia) as unknown as DatabaseLike),
  ]);
  const diferencias = diffInventories(a, b);
  console.log(`Origen ${origen}: ${Object.keys(a).length} colecciones, ${totalDocuments(a)} documentos.`);
  console.log(`Copia  ${copia}: ${Object.keys(b).length} colecciones, ${totalDocuments(b)} documentos.`);
  if (!diferencias.length) {
    console.log('Sin diferencias: la copia tiene exactamente los mismos documentos por colección.');
    return;
  }
  console.log(`\n${diferencias.length} diferencias:`);
  console.table(diferencias.map((d) => ({ coleccion: d.ruta, origen: d.origen, copia: d.copia, diferencia: d.copia - d.origen })));
  process.exitCode = 1;
}

main().catch((error) => {
  console.error('No se pudo comparar:', error instanceof Error ? error.message : error);
  process.exit(1);
});
