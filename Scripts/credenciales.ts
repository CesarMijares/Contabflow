import fs from 'node:fs';
import dotenv from 'dotenv';

/** Carga la cuenta de servicio sin imprimirla: --credenciales <json> o .env.local. */
export function cargarCredenciales(ruta?: string) {
  if (ruta) {
    const json = JSON.parse(fs.readFileSync(ruta, 'utf8'));
    if (json.type !== 'service_account') throw new Error(`${ruta} no es una clave de cuenta de servicio.`);
    process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify(json);
    return;
  }
  if (process.env.FIREBASE_SERVICE_ACCOUNT || !fs.existsSync('.env.local')) return;
  const valor = dotenv.parse(fs.readFileSync('.env.local')).FIREBASE_SERVICE_ACCOUNT;
  if (!valor) return;
  // Distintas herramientas escriben el JSON con comillas escapadas o no: se prueba cada forma.
  const sinComillas = valor.replace(/\\"/g, '"');
  const candidatos = [
    valor,
    sinComillas,
    sinComillas.replace(/\\\\n/g, '\\n'),
    // dotenv convierte \n en salto de línea dentro de comillas dobles: se restaura el escape JSON
    sinComillas.replace(/\\\n/g, '\\n').replace(/\n/g, '\\n'),
  ];
  for (const candidato of candidatos) {
    try {
      const json = JSON.parse(candidato);
      if (json?.type === 'service_account') {
        process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify(json);
        return;
      }
    } catch {
      // probar la siguiente forma
    }
  }
  throw new Error('FIREBASE_SERVICE_ACCOUNT de .env.local no es un JSON válido. Usa --credenciales clave.json.');
}

