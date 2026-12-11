/** Datos compartidos entre la semilla y las pruebas de navegador (ítem 54). */
import { readFileSync } from 'node:fs';
import path from 'node:path';

export const BASE_URL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:3000';
export const SEED_FILE = path.join(__dirname, '.semilla.json');

export type Semilla = {
  email: string;
  password: string;
  companyId: string;
  cliente: string;
  producto: string;
};

export function leerSemilla(): Semilla {
  return JSON.parse(readFileSync(SEED_FILE, 'utf8')) as Semilla;
}

/** Fecha de hoy en Ecuador (UTC-5), como la usa la app para fechaEmision. */
export const hoyEcuador = () => new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
