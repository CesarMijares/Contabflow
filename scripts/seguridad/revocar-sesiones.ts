/**
 * Revoca de una vez las sesiones de ContabFlow y los tokens de Firebase.
 *
 * Uso (con credenciales de Google: gcloud auth application-default login):
 *   npx tsx scripts/seguridad/revocar-sesiones.ts --proyecto staging-contabflow --todos --motivo "simulacro"
 *   npx tsx scripts/seguridad/revocar-sesiones.ts --proyecto ventafacil-i85em --produccion --empresa <companyId> --motivo "CF-2026-01" --confirmar
 *
 * Alcance (uno): --todos | --empresa <companyId> | --usuario <uid>
 * Sin --confirmar solo muestra cuántas sesiones revocaría.
 * En producción exige además --produccion.
 * No imprime correos ni datos personales: solo cantidades y uids con error.
 */
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { revokeSessions, type RevocationScope } from '../../src/lib/session-revocation';

const arg = (nombre: string) => {
  const i = process.argv.indexOf(`--${nombre}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const flag = (nombre: string) => process.argv.includes(`--${nombre}`);

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

async function main() {
  const proyecto = arg('proyecto') || fail('Falta --proyecto (p. ej. staging-contabflow).');
  if (proyecto === 'ventafacil-i85em' && !flag('produccion')) {
    fail('Es el proyecto de producción. Si de verdad quieres revocar ahí, agrega --produccion.');
  }

  const empresa = arg('empresa');
  const usuario = arg('usuario');
  const opciones = [flag('todos'), Boolean(empresa), Boolean(usuario)].filter(Boolean).length;
  if (opciones !== 1) fail('Indica exactamente un alcance: --todos, --empresa <companyId> o --usuario <uid>.');
  const scope: RevocationScope = flag('todos')
    ? { tipo: 'todos' }
    : empresa
      ? { tipo: 'empresa', companyId: empresa }
      : { tipo: 'usuario', uid: usuario! };

  const motivo = (arg('motivo') || '').trim() || fail('Falta --motivo (n.º de incidente o "simulacro").');
  const aplicar = flag('confirmar');

  const app = initializeApp({ credential: applicationDefault(), projectId: proyecto });
  const report = await revokeSessions({ db: getFirestore(app), auth: getAuth(app), scope, aplicar, motivo });

  console.log(`Proyecto: ${proyecto} · alcance: ${scope.tipo} · motivo: ${motivo}`);
  console.log(`Usuarios revisados: ${report.usuarios}`);
  console.log(`Sesiones activas: ${report.sesionesActivas}`);
  if (aplicar) {
    console.log(`Sesiones revocadas: ${report.sesionesRevocadas}`);
    console.log(`Usuarios con tokens de Firebase revocados: ${report.tokensRevocados}`);
    console.log('Las APIs rechazan las sesiones revocadas en máximo 30 s; el token actual de Firebase vence en máximo 1 hora.');
  } else {
    console.log('Modo revisión: no se cambió nada. Agrega --confirmar para revocar.');
  }
  if (report.errores.length) {
    console.error(`Errores (${report.errores.length}):`);
    for (const e of report.errores) console.error(`  ${e.uid}: ${e.error}`);
    process.exit(2);
  }
}

main().catch((error) => fail(error instanceof Error ? error.message : String(error)));
