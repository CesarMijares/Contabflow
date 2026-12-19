import { FieldValue, type Firestore } from 'firebase-admin/firestore';

/**
 * Revocación masiva de sesiones, para usar ante una filtración o una llave expuesta
 * (procedimiento docs/seguridad/procedimiento-vulneraciones.md, paso 2).
 *
 * Por cada usuario del alcance:
 * - marca como revocadas sus sesiones de ContabFlow (users/{uid}/sessions). Las APIs
 *   protegidas las rechazan en máximo 30 s (caché de session-guard);
 * - revoca sus tokens de Firebase, para que no pueda renovar el inicio de sesión: el
 *   token que ya tiene deja de servir en máximo 1 hora.
 *
 * Sin `aplicar` solo cuenta lo que haría.
 */

export type RevocationScope = { tipo: 'todos' } | { tipo: 'empresa'; companyId: string } | { tipo: 'usuario'; uid: string };

export type RevocationReport = {
  usuarios: number;
  sesionesActivas: number;
  sesionesRevocadas: number;
  tokensRevocados: number;
  errores: { uid: string; error: string }[];
};

type AuthLike = { revokeRefreshTokens(uid: string): Promise<void> };

const INACTIVE = new Set(['revoked', 'expired']);

async function uidsFor(db: Firestore, scope: RevocationScope): Promise<string[]> {
  if (scope.tipo === 'usuario') return [scope.uid];
  const collection =
    scope.tipo === 'empresa'
      ? db.collection('companies').doc(scope.companyId).collection('users')
      : db.collection('users');
  const snap = await collection.get();
  return snap.docs.map((doc) => doc.id);
}

export async function revokeSessions({
  db,
  auth,
  scope,
  aplicar,
  motivo,
}: {
  db: Firestore;
  auth: AuthLike;
  scope: RevocationScope;
  aplicar: boolean;
  motivo: string;
}): Promise<RevocationReport> {
  const report: RevocationReport = { usuarios: 0, sesionesActivas: 0, sesionesRevocadas: 0, tokensRevocados: 0, errores: [] };
  const reason = `revocacion_masiva: ${motivo}`.slice(0, 200);

  for (const uid of await uidsFor(db, scope)) {
    report.usuarios += 1;
    try {
      const sessions = await db.collection('users').doc(uid).collection('sessions').get();
      // Una sesión sin estado cuenta como activa (igual que en session-guard).
      const activas = sessions.docs.filter((doc) => !INACTIVE.has(String(doc.data()?.status || 'active').trim()));
      report.sesionesActivas += activas.length;
      if (!aplicar) continue;

      for (let i = 0; i < activas.length; i += 400) {
        const batch = db.batch();
        for (const doc of activas.slice(i, i + 400)) {
          batch.update(doc.ref, { status: 'revoked', revokedAt: FieldValue.serverTimestamp(), revokedReason: reason });
        }
        await batch.commit();
      }
      report.sesionesRevocadas += activas.length;

      await auth.revokeRefreshTokens(uid);
      report.tokensRevocados += 1;
    } catch (error) {
      report.errores.push({ uid, error: error instanceof Error ? error.message : String(error) });
    }
  }

  return report;
}
