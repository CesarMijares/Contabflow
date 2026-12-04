import {NextResponse} from 'next/server';
import { firebaseProjectsStatus } from '@/lib/firebase-env';

export const dynamic = 'force-dynamic';

export function GET() {
  return NextResponse.json(
    {
      ok: true,
      app: 'contabflow-saas',
      environment: process.env.NODE_ENV || 'development',
      version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || 'local',
      region: process.env.VERCEL_REGION || 'local',
      vercelEnv: process.env.VERCEL_ENV || 'local',
      firebase: firebaseProjectsStatus(),
      timestamp: new Date().toISOString(),
    },
    {
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
