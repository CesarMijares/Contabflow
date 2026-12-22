import { fechaVencimiento } from '@/lib/tax-calendar';

/** Siguiente fecha de declaración mensual desde `hoy` (AAAA-MM-DD) y los novenos dígitos que vencen ese día. */
export function proximoVencimiento(hoy: string) {
  const [anio, mes] = hoy.split('-').map(Number);
  const siguiente = mes === 12 ? [anio + 1, 1] : [anio, mes + 1];
  const fechas = [[anio, mes], siguiente]
    .flatMap(([a, m]) => [1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((digito) => ({ digito, fecha: fechaVencimiento(a, m, digito) })))
    .filter((x) => x.fecha >= hoy)
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
  const fecha = fechas[0].fecha;
  const dias = Math.round((Date.parse(fecha) - Date.parse(hoy)) / 86_400_000);
  return { fecha, dias, digitos: fechas.filter((x) => x.fecha === fecha).map((x) => x.digito) };
}
