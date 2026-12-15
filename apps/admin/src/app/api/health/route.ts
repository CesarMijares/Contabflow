import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({
    ok: true,
    app: 'contabflow-admin',
    phase: 0,
    config: {
      firebaseClient: Boolean(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID),
      firebaseAdmin: Boolean(process.env.FIREBASE_SERVICE_ACCOUNT),
      mfaKey: Boolean(process.env.FIRMA_ENCRYPTION_KEY),
    },
  });
}
