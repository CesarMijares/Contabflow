import { NextResponse } from 'next/server';
import { firebaseProjectsStatus } from '@/lib/firebase-env';
import { checkEncryptionKey, isUnhealthy } from '@/lib/encryption-key-check';
import { sriProviderRuc } from '@/lib/sri';

export const dynamic = 'force-dynamic';

/**
 * Salud de la app para el monitor de Better Stack. Responde 503 si la clave de cifrado
 * (FIRMA_ENCRYPTION_KEY) no coincide con la usada para guardar los datos cifrados: en ese caso
 * nadie puede pasar la verificación en dos pasos con su app ni firmar comprobantes.
 */
export async function GET() {
  const encryptionKey = await checkEncryptionKey();
  const ok = !isUnhealthy(encryptionKey);
  return NextResponse.json(
    {
      ok,
      app: 'contabflow-saas',
      environment: process.env.NODE_ENV || 'development',
      version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || 'local',
      region: process.env.VERCEL_REGION || 'local',
      vercelEnv: process.env.VERCEL_ENV || 'local',
      firebase: firebaseProjectsStatus(),
      encryptionKey,
      // Anexo 26 (Res. NAC-DGERCGC26-00000027): sin esto los comprobantes salen sin «RUC Proveedor». No pone la salud en rojo.
      sriProveedorRuc: Boolean(sriProviderRuc()),
      timestamp: new Date().toISOString(),
    },
    {
      status: ok ? 200 : 503,
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
