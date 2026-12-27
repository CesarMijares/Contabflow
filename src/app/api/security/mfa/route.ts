import { NextRequest, NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { rawAdminAuth } from '@/lib/firebase-admin';
import { accessDeniedResponse, HttpError, safeErrorMessage } from '@/lib/http-error';
import { enforceRateLimit } from '@/lib/rate-limit';
import { requireActiveSession } from '@/lib/session-guard';
import { generateTotpSecret, otpauthUri } from '@/lib/totp';
import {
  confirmEnrollment,
  disableMfa,
  enforceMfa,
  getMfaDoc,
  isMfaRequired,
  markSessionVerified,
  MFA_SESSION_HOURS,
  regenerateRecoveryCodes,
  startEnrollment,
  verifySecondFactor,
  trustDevice,
} from '@/lib/mfa-guard';

/**
 * Verificación en dos pasos. Usa rawAdminAuth: estas rutas deben funcionar ANTES de pasar la 2FA.
 * GET  → estado.
 * POST { action: 'setup' }                    → QR + secreto (pendiente hasta confirmar).
 * POST { action: 'enable', code }             → activa y devuelve 10 códigos de recuperación.
 * POST { action: 'verify', code }             → valida la sesión actual (código TOTP o de recuperación).
 * POST { action: 'regenerate-codes', code }   → nuevos códigos de recuperación.
 * POST { action: 'disable', code }            → desactiva (no permitido a dueños ni administradores).
 */
async function authenticate(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) throw new HttpError('No autorizado.', 401);
  const decoded = await rawAdminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
  const { sessionId } = await requireActiveSession(request, decoded.uid);
  return { decoded, sessionId };
}

export async function GET(request: NextRequest) {
  try {
    const { decoded, sessionId } = await authenticate(request);
    const [doc, required] = await Promise.all([getMfaDoc(decoded.uid), isMfaRequired(decoded)]);
    let sessionVerified = false;
    if (doc.enabled) {
      try {
        await enforceMfa(decoded, sessionId);
        sessionVerified = true;
      } catch {
        sessionVerified = false;
      }
    }
    return NextResponse.json({
      enabled: doc.enabled === true,
      required,
      sessionVerified,
      recoveryLeft: (doc.recoveryHashes || []).length,
      sessionHours: MFA_SESSION_HOURS,
    });
  } catch (error) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudo leer la verificación en dos pasos.') }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const { decoded, sessionId } = await authenticate(request);
    const body = await request.json().catch(() => ({}));
    const action = String(body.action || '');
    const code = String(body.code || '');
    const doc = await getMfaDoc(decoded.uid);

    if (action === 'setup') {
      await enforceRateLimit('mfaSetup', decoded.uid);
      if (doc.enabled) {
        throw new HttpError('La verificación en dos pasos ya está activa.', 409, 'MFA_ALREADY_ENABLED');
      }
      const secret = generateTotpSecret();
      await startEnrollment(decoded.uid, secret);
      const uri = otpauthUri(secret, decoded.email || decoded.uid);
      const qrDataUrl = await QRCode.toDataURL(uri, { margin: 1, width: 220 });
      return NextResponse.json({ secret, otpauthUri: uri, qrDataUrl });
    }

    if (action === 'enable') {
      await enforceRateLimit('mfaVerify', decoded.uid);
      if (doc.enabled) throw new HttpError('La verificación en dos pasos ya está activa.', 409, 'MFA_ALREADY_ENABLED');
      const recoveryCodes = await confirmEnrollment(decoded.uid, code, sessionId);
      return NextResponse.json({ success: true, recoveryCodes });
    }

    if (action === 'verify') {
      await enforceRateLimit('mfaVerify', decoded.uid);
      const result = await verifySecondFactor(decoded.uid, code);
      await markSessionVerified(decoded.uid, sessionId);
      // M-14: confiar en este dispositivo por 30 días si la persona lo pide.
      const trusted = body?.trustDevice
        ? await trustDevice(decoded.uid, request.headers.get('x-contabflow-device-id'))
        : false;
      return NextResponse.json({ success: true, ...result, trusted });
    }

    if (action === 'regenerate-codes' || action === 'disable') {
      await enforceRateLimit('mfaVerify', decoded.uid);
      await verifySecondFactor(decoded.uid, code);
      if (action === 'regenerate-codes') {
        const recoveryCodes = await regenerateRecoveryCodes(decoded.uid);
        return NextResponse.json({ success: true, recoveryCodes });
      }
      if (await isMfaRequired(decoded)) {
        throw new HttpError(
          'Los dueños de empresa y administradores no pueden desactivar la verificación en dos pasos.',
          403,
          'MFA_REQUIRED_FOR_ROLE'
        );
      }
      await disableMfa(decoded.uid);
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: 'Acción no válida.' }, { status: 400 });
  } catch (error) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    if (error instanceof HttpError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudo completar la verificación.') }, { status: 500 });
  }
}
