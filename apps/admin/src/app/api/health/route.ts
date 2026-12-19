import { NextResponse } from 'next/server';
import { checkEncryptionKey, isUnhealthy } from '@/lib/encryption-key-check';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Responde 503 si la clave de cifrado de esta app no coincide con la de ContabFlow. */
export async function GET() {
  const encryptionKey = await checkEncryptionKey();
  const ok = !isUnhealthy(encryptionKey);
  return NextResponse.json(
    {
      ok,
      app: 'contabflow-admin',
      phase: 0,
      config: {
        firebaseClient: Boolean(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID),
        firebaseAdmin: Boolean(process.env.FIREBASE_SERVICE_ACCOUNT),
        mfaKey: Boolean(process.env.FIRMA_ENCRYPTION_KEY),
      },
      encryptionKey,
    },
    { status: ok ? 200 : 503, headers: { 'Cache-Control': 'no-store' } }
  );
}
