export const LOCAL_SCANNER_AGENT_URL = 'http://127.0.0.1:4567';

export type ScannerDevice = {
  id: string;
  name: string;
  kind?: string;
  isDefault?: boolean;
};

export type ScannerHealth = {
  ok: boolean;
  version?: string;
  platform?: string;
  scannerProvider?: string;
  wiaAvailable?: boolean;
  listenUrl?: string;
};

const SCANNER_STATUS_TIMEOUT_MS = 8000;
const SCANNER_SCAN_TIMEOUT_MS = 120000;

function timeoutSignal(timeoutMs = SCANNER_STATUS_TIMEOUT_MS) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  return { signal: controller.signal, clear: () => clearTimeout(timeoutId) };
}

async function fetchAgent(path: string, init?: RequestInit, timeoutMs = SCANNER_STATUS_TIMEOUT_MS) {
  const timeout = timeoutSignal(timeoutMs);
  try {
    return await fetch(`${LOCAL_SCANNER_AGENT_URL}${path}`, {
      ...init,
      mode: 'cors',
      signal: timeout.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
  } finally {
    timeout.clear();
  }
}

export async function getScannerHealth(): Promise<ScannerHealth> {
  const response = await fetchAgent('/health', { method: 'GET' });
  if (!response.ok) {
    throw new Error('El agente local de scanner no responde.');
  }
  return response.json();
}

export async function getScannerDevices(): Promise<ScannerDevice[]> {
  const response = await fetchAgent('/devices', { method: 'GET' });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(result?.error || 'No se pudieron leer los scanners locales.');
  }
  return Array.isArray(result?.devices) ? result.devices : [];
}

function base64ToFile(base64: string, fileName: string, contentType: string) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new File([bytes], fileName, { type: contentType });
}

export async function scanDocumentFromLocalAgent(options?: {
  deviceId?: string;
  documentType?: 'purchase-invoice' | 'sales-invoice' | 'generic';
}) {
  let response: Response;
  try {
    response = await fetchAgent(
      '/scan',
      {
        method: 'POST',
        body: JSON.stringify({
          deviceId: options?.deviceId ?? null,
          documentType: options?.documentType ?? 'generic',
          format: 'jpeg',
          colorMode: 'grayscale',
          resolutionDpi: 150,
        }),
      },
      SCANNER_SCAN_TIMEOUT_MS
    );
  } catch (error: any) {
    if (error?.name === 'AbortError') {
      throw new Error('El scanner tardo demasiado en devolver el documento. Revisa el alimentador o intenta con menor resolucion.');
    }
    throw error;
  }

  const contentType = response.headers.get('content-type') || '';
  if (!response.ok) {
    const result = contentType.includes('application/json') ? await response.json().catch(() => null) : null;
    throw new Error(result?.error || 'No se pudo escanear el documento.');
  }

  if (contentType.startsWith('image/') || contentType === 'application/pdf') {
    const blob = await response.blob();
    const extension = contentType === 'application/pdf' ? 'pdf' : contentType.includes('jpeg') ? 'jpg' : 'png';
    return new File([blob], `documento-escaneado-${Date.now()}.${extension}`, { type: contentType });
  }

  const result = await response.json().catch(() => null);
  if (!result?.base64) {
    throw new Error('El agente local no devolvio un documento valido.');
  }

  return base64ToFile(
    String(result.base64),
    String(result.fileName || `documento-escaneado-${Date.now()}.png`),
    String(result.contentType || 'image/png')
  );
}
