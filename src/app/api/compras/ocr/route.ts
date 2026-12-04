import { NextRequest, NextResponse } from 'next/server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { extractPurchaseInvoice } from '@/ai/flows/extract-purchase-invoice';
import { requireActiveSession } from '@/lib/session-guard';

type ProductCandidate = {
  id: string;
  codigo_principal?: string;
  codigo?: string;
  nombre?: string;
  unidad_medida?: string;
  precio_unitario?: number;
  tarifa_iva?: string;
};

type ProviderCandidate = {
  id: string;
  nombre?: string;
  razon_social?: string;
  ruc?: string;
};

const normalize = (value: unknown) =>
  String(value ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

const digits = (value: unknown) => String(value ?? '').replace(/\D/g, '');

const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const normalizeDocumentNumber = (value: unknown) => String(value || '').trim().slice(0, 18);

const normalizeDate = (value: unknown) => {
  const raw = String(value || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;

  const match = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (!match) return '';

  const day = match[1].padStart(2, '0');
  const month = match[2].padStart(2, '0');
  return `${match[3]}-${month}-${day}`;
};

const scoreTextMatch = (needle: string, haystack: string) => {
  const normalizedNeedle = normalize(needle);
  const normalizedHaystack = normalize(haystack);
  if (!normalizedNeedle || !normalizedHaystack) return 0;
  if (normalizedHaystack.includes(normalizedNeedle) || normalizedNeedle.includes(normalizedHaystack)) return 0.92;

  const words = normalizedNeedle.split(/\s+/).filter((word) => word.length >= 3);
  if (words.length === 0) return 0;
  const matched = words.filter((word) => normalizedHaystack.includes(word)).length;
  return matched / words.length;
};

const findProviderMatch = (providers: ProviderCandidate[], supplierName: string, supplierRuc: string) => {
  const supplierDigits = digits(supplierRuc);
  const byRuc = supplierDigits
    ? providers.find((provider) => digits(provider.ruc) === supplierDigits)
    : null;

  if (byRuc) {
    return {
      id: byRuc.id,
      nombre: byRuc.nombre || byRuc.razon_social || '',
      ruc: byRuc.ruc || '',
      confidence: 1,
      reason: 'ruc',
    };
  }

  const ranked = providers
    .map((provider) => ({
      provider,
      score: scoreTextMatch(supplierName, `${provider.nombre || ''} ${provider.razon_social || ''}`),
    }))
    .sort((a, b) => b.score - a.score)[0];

  if (!ranked || ranked.score < 0.55) return null;

  return {
    id: ranked.provider.id,
    nombre: ranked.provider.nombre || ranked.provider.razon_social || '',
    ruc: ranked.provider.ruc || '',
    confidence: ranked.score,
    reason: 'name',
  };
};

const findProductMatch = (products: ProductCandidate[], description: string, code?: string) => {
  const codeTerm = normalize(code);
  if (codeTerm) {
    const byCode = products.find(
      (product) =>
        normalize(product.codigo_principal).includes(codeTerm) ||
        normalize(product.codigo).includes(codeTerm) ||
        codeTerm.includes(normalize(product.codigo_principal)) ||
        codeTerm.includes(normalize(product.codigo))
    );
    if (byCode) {
      return {
        id: byCode.id,
        nombre: byCode.nombre || '',
        unidad: byCode.unidad_medida || 'unidad',
        precioVenta: numberValue(byCode.precio_unitario),
        tarifaIva: byCode.tarifa_iva ?? '15',
        confidence: 0.96,
        reason: 'code',
      };
    }
  }

  const ranked = products
    .map((product) => ({
      product,
      score: scoreTextMatch(description, `${product.codigo_principal || ''} ${product.codigo || ''} ${product.nombre || ''}`),
    }))
    .sort((a, b) => b.score - a.score)[0];

  if (!ranked || ranked.score < 0.5) return null;

  return {
    id: ranked.product.id,
    nombre: ranked.product.nombre || '',
    unidad: ranked.product.unidad_medida || 'unidad',
    precioVenta: numberValue(ranked.product.precio_unitario),
    tarifaIva: ranked.product.tarifa_iva ?? '15',
    confidence: ranked.score,
    reason: 'name',
  };
};

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    if (!process.env.GOOGLE_GENAI_API_KEY && !process.env.GEMINI_API_KEY) {
      return NextResponse.json(
        { error: 'OCR no configurado. Define GOOGLE_GENAI_API_KEY en las variables de entorno.' },
        { status: 503 }
      );
    }

    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    await enforceRateLimit('ocr', decoded.uid);
    await requireActiveSession(request, decoded.uid);
    const formData = await request.formData();
    const companyId = String(formData.get('companyId') || '').trim();
    const file = formData.get('file');

    if (!companyId || !(file instanceof File)) {
      return NextResponse.json({ error: 'Empresa e imagen son obligatorias.' }, { status: 400 });
    }

    if (!file.type.startsWith('image/')) {
      return NextResponse.json({ error: 'Adjunta una imagen JPG, PNG o WebP.' }, { status: 400 });
    }

    if (file.size > 5 * 1024 * 1024) {
      return NextResponse.json({ error: 'La imagen no debe superar 5 MB.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite analizar facturas de compra.'
    );
    await requireCompanyPlan(companyId, 'basic', 'Compras OCR', 'analizar facturas de compra');
    await enforceRateLimit('ocrCompanyDay', companyId);

    const companyRef = adminDb.collection('companies').doc(companyId);
    const [providersSnap, productsSnap] = await Promise.all([
      companyRef.collection('proveedores').get(),
      companyRef.collection('productos').get(),
    ]);

    const providers = providersSnap.docs.map((docSnap) => ({
      id: docSnap.id,
      ...(docSnap.data() as Omit<ProviderCandidate, 'id'>),
    }));
    const products = productsSnap.docs.map((docSnap) => ({
      id: docSnap.id,
      ...(docSnap.data() as Omit<ProductCandidate, 'id'>),
    }));

    const buffer = Buffer.from(await file.arrayBuffer());
    const imageDataUri = `data:${file.type};base64,${buffer.toString('base64')}`;
    const ocr = await extractPurchaseInvoice({
      imageDataUri,
      fileName: file.name,
    });

    const providerMatch = findProviderMatch(providers, ocr.supplierName, ocr.supplierRuc);
    const items = (ocr.items ?? []).map((item) => {
      const productMatch = findProductMatch(products, item.description, item.code);
      const quantity = numberValue(item.quantity);
      const unitPrice = numberValue(item.unitPrice);
      const subtotal = numberValue(item.subtotal) || quantity * unitPrice;

      return {
        description: item.description,
        code: item.code || '',
        quantity,
        unitPrice,
        subtotal,
        ivaRate: numberValue(item.ivaRate),
        productMatch,
      };
    });

    const matchedItems = items.filter((item) => item.productMatch);
    const warnings = [
      ...(ocr.warnings ?? []),
      ...(!providerMatch ? ['No se pudo vincular el proveedor automaticamente.'] : []),
      ...(items.length > 0 && matchedItems.length < items.length
        ? [`${items.length - matchedItems.length} item(s) no coinciden con productos existentes.`]
        : []),
    ];

    return NextResponse.json({
      success: true,
      extracted: {
        supplierName: ocr.supplierName,
        supplierRuc: digits(ocr.supplierRuc),
        documentNumber: normalizeDocumentNumber(ocr.documentNumber),
        authorizationNumber: ocr.authorizationNumber,
        issueDate: normalizeDate(ocr.issueDate),
        subtotal: numberValue(ocr.subtotal),
        subtotal0: numberValue(ocr.subtotal0),
        subtotalIva: numberValue(ocr.subtotalIva),
        iva: numberValue(ocr.iva),
        total: numberValue(ocr.total),
        confidence: numberValue(ocr.confidence),
      },
      providerMatch,
      items,
      accountingPreview: {
        subtotal: numberValue(ocr.subtotal) || items.reduce((sum, item) => sum + item.subtotal, 0),
        iva: numberValue(ocr.iva),
        total: numberValue(ocr.total),
        form104: {
          compras15: numberValue(ocr.subtotalIva),
          compras0: numberValue(ocr.subtotal0),
          ivaCompras: numberValue(ocr.iva),
        },
      },
      warnings,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo analizar la factura con OCR.') },
      { status: 500 }
    );
  }
}
