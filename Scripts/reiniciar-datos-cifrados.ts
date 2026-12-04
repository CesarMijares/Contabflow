/**
 * Cuando se cambia FIRMA_ENCRYPTION_KEY sin conservar la anterior, lo cifrado con ella ya no se
 * puede leer. Este script borra SOLO esos datos para volver a crearlos con la clave nueva:
 *   - users/{uid}/private/mfa                → cada usuario vuelve a activar la verificación en dos pasos
 *   - companies/{id}/config/firma_certificado → el .p12 cifrado
 *   - companies/{id}/config/perfil_firma      → se quitan la clave cifrada del .p12 y la marca de verificada
 * No toca asientos, facturas, clientes ni ningún otro dato.
 *
 * Por defecto solo MUESTRA lo que haría. Para ejecutar, agrega --confirmar.
 *   npx tsx Scripts/reiniciar-datos-cifrados.ts --credenciales C:\claves\produccion.json
 *   npx tsx Scripts/reiniciar-datos-cifrados.ts --credenciales C:\claves\produccion.json --confirmar
 */
import { FieldValue } from 'firebase-admin/firestore';
import { cargarCredenciales } from './credenciales';

function argumento(nombre: string) {
  const i = process.argv.indexOf(`--${nombre}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  cargarCredenciales(argumento('credenciales'));
  if (!process.env.FIREBASE_SERVICE_ACCOUNT) {
    throw new Error('Faltan credenciales: --credenciales ruta\\clave.json');
  }
  const proyecto = String(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT).project_id || '');
  const confirmar = process.argv.includes('--confirmar');
  console.log(`Proyecto: ${proyecto}  ·  modo: ${confirmar ? 'EJECUTAR' : 'solo mostrar (agrega --confirmar)'}\n`);

  const { adminDb } = await import('@/lib/firebase-admin');

  const mfa = (await adminDb.collectionGroup('private').get()).docs.filter((d) => d.id === 'mfa');
  console.log(`Verificación en dos pasos a reiniciar: ${mfa.length} usuario(s)`);
  for (const d of mfa) console.log(`  - users/${d.ref.parent.parent?.id}`);

  const certificados = (await adminDb.collectionGroup('config').get()).docs.filter((d) => d.id === 'firma_certificado');
  const perfiles = (await adminDb.collectionGroup('config').get()).docs.filter(
    (d) => d.id === 'perfil_firma' && (d.data()?.certificado_password || d.data()?.certificado_pathname)
  );
  const empresas = new Set([...certificados, ...perfiles].map((d) => d.ref.parent.parent?.id));
  console.log(`\nFirmas electrónicas a volver a subir: ${empresas.size} empresa(s)`);
  for (const id of empresas) {
    const nombre = (await adminDb.collection('companies').doc(String(id)).get()).data()?.name ?? '';
    console.log(`  - ${nombre || id}`);
  }

  if (!confirmar) {
    console.log('\nNada cambió. Revisa la lista y repite con --confirmar.');
    return;
  }

  for (const d of mfa) await d.ref.delete();
  for (const d of certificados) await d.ref.delete();
  for (const d of perfiles) {
    await d.ref.update({
      certificado_password: FieldValue.delete(),
      certificado_password_configurada: false,
      certificado_pathname: FieldValue.delete(),
      certificado_url: FieldValue.delete(),
      certificado_verificado_at: FieldValue.delete(),
      certificado_verificado_para: FieldValue.delete(),
      certificado_reinicio_motivo: 'Cambio de la clave de cifrado del servidor: vuelve a subir la firma .p12.',
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
  console.log('\nListo. Los dueños activarán de nuevo la verificación en dos pasos al entrar,');
  console.log('y cada empresa debe volver a subir su firma .p12 en Configuración fiscal.');
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(`Error: ${error.message}`);
    process.exit(1);
  }
);
