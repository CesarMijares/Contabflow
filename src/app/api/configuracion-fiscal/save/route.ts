import { FieldValue } from 'firebase-admin/firestore';
import { recordUsage } from '@/lib/usage-admin';
import { fechaEcuador } from '@/lib/fecha-ecuador';
import { HttpError, accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { NextRequest, NextResponse } from 'next/server';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { validateFirmaChange } from '@/lib/sri-environment';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { encryptSecret, isEncryptedSecret } from '@/lib/secret-box';
import {
  assertUsableCertificate,
  readCertificatePassword,
  resolveCertificatePathname,
} from '@/lib/sri-certificate';
import { readCertificate } from '@/lib/sri-certificate-store';

import { ambienteOf, posSerie } from '@/lib/pos-emision';
import { MAX_ULTIMO_EMITIDO } from '@/lib/secuenciales';

const clean = (value: unknown) => String(value ?? '').trim();

const SECTION_DOC: Record<string, string> = {
  firma: 'perfil_firma',
  impuestos: 'impuestos',
  obligaciones: 'obligaciones',
  facturacion_fisica: 'facturacion_fisica',
};

function sanitizePayload(section: string, payload: Record<string, unknown>) {
  if (section === 'firma') {
    const ruc = clean(payload.ruc);
    if (ruc && !/^\d{13}$/.test(ruc)) {
      throw new Error('El RUC del emisor debe tener 13 digitos numericos.');
    }
  }

  const entries = Object.entries(payload).filter(
    ([key]) =>
      ![
        'id',
        'companyId',
        'createdBy',
        'createdAt',
        'certificado_password_configurada',
        // Estos los calcula solo el servidor al abrir el .p12; el navegador no puede fijarlos.
        'certificado_verificado_at',
        'certificado_verificado_para',
        'fecha_vigencia',
        'propietario',
        // Los controla el cambio de ambiente (src/lib/sri-environment.ts).
        'secuencial_por_ambiente',
        'secuencial_nc_por_ambiente',
        'secuencial_nd_por_ambiente',
        'secuencial_ret_por_ambiente',
        'secuencial_gr_por_ambiente',
        'secuencial_lc_por_ambiente',
        'secuenciales_historial',
        'secuenciales_punto',
        'ultimo_electronico',
        'ambiente_cambiado_at',
        'ambiente_cambiado_por',
        'confirmacion_ambiente',
        'aviso_vencimiento',
      ].includes(key)
  );

  if (section === 'firma') {
    // La contraseña del .p12 se guarda solo cifrada. Si llega vacía, se conserva la anterior.
    const index = entries.findIndex(([key]) => key === 'certificado_password');
    if (index >= 0) {
      const raw = entries[index][1];
      const password = typeof raw === 'string' ? raw : '';
      if (!password || isEncryptedSecret(password)) {
        entries.splice(index, 1);
      } else {
        entries[index] = ['certificado_password', encryptSecret(password)];
      }
    }
  }

  return Object.fromEntries(entries);
}

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const body = await request.json();
    const companyId = clean(body.companyId);
    const section = clean(body.section);
    const payload = (body.payload ?? {}) as Record<string, unknown>;
    const docId = SECTION_DOC[section];

    if (!companyId || !docId) {
      return NextResponse.json({ error: 'Empresa y seccion son obligatorias.' }, { status: 400 });
    }

    const { role } = await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite modificar la configuracion fiscal.'
    );
    await requireCompanyPlan(companyId, 'basic', 'Configuracion fiscal', 'modificar configuracion fiscal');

    const ts = new Date().toISOString();
    const companyRef = adminDb.collection('companies').doc(companyId);
    const newPassword =
      section === 'firma' && typeof payload.certificado_password === 'string' && !isEncryptedSecret(payload.certificado_password)
        ? payload.certificado_password
        : '';
    const cleanPayload = sanitizePayload(section, payload);

    // H-11: un campo de identidad que llega vacío no borra el que ya estaba (p. ej. al guardar solo la
    // contraseña del certificado). Se completa con lo guardado antes de escribir perfil_firma y la empresa.
    if (section === 'firma') {
      const anterior = ((await companyRef.collection('config').doc('perfil_firma').get()).data() ?? {}) as Record<string, unknown>;
      const empresa = ((await companyRef.get()).data() ?? {}) as Record<string, any>;
      const respaldo: Record<string, unknown> = {
        ruc: anterior.ruc || empresa.ruc,
        razon_social: anterior.razon_social || empresa.legalName,
        nombre_comercial: anterior.nombre_comercial || empresa.sriIssuer?.nombre_comercial,
        direccion_matriz: anterior.direccion_matriz || empresa.direccion,
        direccion_establecimiento: anterior.direccion_establecimiento || empresa.sriIssuer?.direccion_establecimiento,
      };
      for (const [campo, valor] of Object.entries(respaldo)) {
        if (!clean(cleanPayload[campo]) && clean(valor)) cleanPayload[campo] = clean(valor);
      }
    }


    // Al guardar la firma, se abre el .p12 con la contraseña para avisar AHORA si
    // la contraseña es incorrecta o el certificado venció (no recién al emitir).
    let certificateInfo: { fecha_vigencia: string; propietario: string } | null = null;
    if (section === 'firma' && clean(payload.tipo_firma || 'archivo') === 'archivo') {
      const currentSnap = await companyRef.collection('config').doc('perfil_firma').get();
      const current = (currentSnap.data() ?? {}) as Record<string, unknown>;
      const pathname = resolveCertificatePathname(companyId, {
        certificado_pathname: clean(payload.certificado_pathname) || clean(current.certificado_pathname),
        certificado_url: clean(payload.certificado_url) || clean(current.certificado_url),
      });
      const password = newPassword || readCertificatePassword(current.certificado_password).password;
      // Se verifica si cambió la contraseña o el archivo, o si este archivo aún no
      // se había verificado (configuraciones guardadas antes de esta validación).
      const certificateChanged =
        Boolean(newPassword) ||
        clean(payload.certificado_pathname) !== clean(current.certificado_pathname) ||
        clean(current.certificado_verificado_para) !== pathname;

      if (pathname && password && certificateChanged) {
        const p12 = await readCertificate(companyId, pathname);
        const { notAfter, owner } = await assertUsableCertificate(p12, password).catch((error: Error) => {
          throw Object.assign(new Error(error.message), { status: 400 });
        });
        certificateInfo = { fecha_vigencia: fechaEcuador(notAfter), propietario: owner };
        Object.assign(cleanPayload, certificateInfo, {
          certificado_verificado_at: ts,
          certificado_verificado_para: pathname,
        });
      }
    }

    // Cambio de ambiente SRI y secuencial (después de verificar el .p12, para que un
    // certificado recién subido cuente): reglas en src/lib/sri-environment.ts.
    let environmentChange: Awaited<ReturnType<typeof validateFirmaChange>> | null = null;
    if (section === 'firma') {
      const currentFirma = (await companyRef.collection('config').doc('perfil_firma').get()).data() ?? {};
      environmentChange = await validateFirmaChange({
        companyRef,
        current: currentFirma,
        next: { ...cleanPayload, ambiente: cleanPayload.ambiente ?? currentFirma.ambiente },
        role,
        confirmacion: payload.confirmacion_ambiente,
      });
      Object.assign(cleanPayload, environmentChange.fields);
      if (environmentChange.changed) cleanPayload.ambiente_cambiado_por = decoded.uid;
    }

    // Punto de emisión y último número del Punto de venta (H-26): solo un administrador, y el número solo sube.
    if (section === 'facturacion_fisica' && (payload.punto_emision !== undefined || payload.ultimo_electronico !== undefined)) {
      const punto = clean(payload.punto_emision);
      if (punto && !/^\d{3}$/.test(punto)) throw new HttpError('El punto de emisión debe tener 3 dígitos, por ejemplo 002.', 400);
      const [firmaSnap, posSnap] = await Promise.all([
        companyRef.collection('config').doc('perfil_firma').get(),
        companyRef.collection('config').doc(docId).get(),
      ]);
      const firma = firmaSnap.data() ?? {};
      const actual = posSerie(firma, posSnap.data());
      const nueva = posSerie(firma, { ...posSnap.data(), punto_emision: punto });
      const pedido = !nueva.propia || payload.ultimo_electronico === undefined ? nueva.ultimo : Number(payload.ultimo_electronico);
      if (!Number.isInteger(pedido) || pedido < 0 || pedido > MAX_ULTIMO_EMITIDO) throw new HttpError('El último número emitido no es válido.', 400);
      if (pedido < nueva.ultimo) throw new HttpError(`El último número de ${nueva.clave} no puede bajar de ${nueva.ultimo}: ya se usó.`, 400);
      if ((nueva.clave !== actual.clave || pedido !== nueva.ultimo) && role !== 'owner' && role !== 'admin') {
        throw new HttpError('Solo el dueño o un administrador puede cambiar el punto de emisión y su numeración.', 403);
      }
      cleanPayload.punto_emision = punto;
      if (nueva.propia && pedido !== nueva.ultimo) cleanPayload.secuenciales_punto = { [nueva.clave]: { [ambienteOf(firma)]: pedido } };
    }
    if (section === 'firma' && cleanPayload.punto_emision !== undefined) {
      // Si Facturas pasara a usar el punto del POS, las dos numeraciones se repetirían.
      const pos = (await companyRef.collection('config').doc('facturacion_fisica').get()).data();
      const previa = (await companyRef.collection('config').doc('perfil_firma').get()).data() ?? {};
      const usada = pos?.punto_emision && clean(pos.punto_emision) === clean(cleanPayload.punto_emision) && clean(previa.punto_emision) !== clean(cleanPayload.punto_emision);
      if (usada) throw new HttpError(`El punto de emisión ${clean(cleanPayload.punto_emision)} ya lo usa el Punto de venta. Elige otro.`, 400);
    }

    await companyRef.collection('config').doc(docId).set(
      {
        ...cleanPayload,
        companyId,
        updated_at: ts,
        updatedBy: decoded.uid,
      },
      { merge: true }
    );

    if (section === 'firma') {
      await companyRef.set(
        {
          ruc: clean(cleanPayload.ruc),
          legalName: clean(cleanPayload.razon_social),
          name: clean(cleanPayload.nombre_comercial) || clean(cleanPayload.razon_social),
          direccion: clean(cleanPayload.direccion_matriz),
          sriIssuer: {
            ruc: clean(cleanPayload.ruc),
            razon_social: clean(cleanPayload.razon_social),
            nombre_comercial: clean(cleanPayload.nombre_comercial),
            direccion_matriz: clean(cleanPayload.direccion_matriz),
            direccion_establecimiento: clean(cleanPayload.direccion_establecimiento),
            codigo_establecimiento: clean(cleanPayload.codigo_establecimiento) || '001',
            punto_emision: clean(cleanPayload.punto_emision) || '001',
            secuencial_actual: Number(cleanPayload.secuencial_actual ?? 0) || 0,
            ambiente: clean(cleanPayload.ambiente) || 'pruebas',
          },
          updatedAt: ts,
        },
        { merge: true }
      );
    }

    if (section === 'firma') {
      if (clean(cleanPayload.ruc) && clean(cleanPayload.razon_social) && clean(cleanPayload.direccion_matriz)) {
        await recordUsage(companyId, 'datos_fiscales');
      }
      if (certificateInfo) await recordUsage(companyId, 'firma_cargada');
    }

    const descriptions: Record<string, string> = {
      firma: `Actualizo firma electronica y datos del emisor en ambiente ${clean(cleanPayload.ambiente) || 'pruebas'}.`,
      impuestos: `Actualizo impuestos. IVA configurado en ${Number(cleanPayload.iva ?? 0) || 0}%.`,
      obligaciones: 'Actualizo obligaciones tributarias de la empresa.',
      facturacion_fisica: `Actualizo configuracion de facturacion fisica/POS con prefijo ${clean(cleanPayload.prefijo)}.`,
    };

    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'CONFIGURAR',
      module: 'Configuracion Fiscal',
      description: descriptions[section] || 'Actualizo configuracion fiscal.',
    });

    if (environmentChange?.changed) {
      const destino = environmentChange.to === 'produccion' ? 'PRODUCCIÓN' : 'PRUEBAS';
      await createAuditRecordAdmin({
        companyId,
        uid: decoded.uid,
        action: 'CONFIGURAR',
        module: 'Configuracion Fiscal',
        description: `Cambio el ambiente SRI de ${environmentChange.from} a ${environmentChange.to}. Secuencial inicial ${String(cleanPayload.secuencial_actual)}.`,
      });
      await companyRef.collection('notifications').add({
        title: `Facturación electrónica en ${destino}`,
        description:
          environmentChange.to === 'produccion'
            ? `Desde ahora los comprobantes tienen validez fiscal ante el SRI. Cambio hecho por ${decoded.email || 'un administrador'}.`
            : `Los comprobantes nuevos se envían al ambiente de pruebas del SRI y no tienen validez fiscal. Cambio hecho por ${decoded.email || 'un administrador'}.`,
        href: '/configuracion-fiscal',
        severity: 'warning',
        isActive: true,
        readBy: [],
        createdAt: FieldValue.serverTimestamp(),
      });
    }

    return NextResponse.json({
      success: true,
      section,
      ...(environmentChange ? { ambiente: environmentChange.to, secuencial_actual: cleanPayload.secuencial_actual } : {}),
      certificado: certificateInfo
        ? {
            ...certificateInfo,
            certificado_verificado_at: ts,
            certificado_verificado_para: cleanPayload.certificado_verificado_para,
          }
        : null,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo guardar la configuracion fiscal.') },
      { status: Number(error.status) || 500 }
    );
  }
}
