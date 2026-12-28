import { escapeHtml } from '@/lib/email';
const money = (n: unknown) => (Number(n) || 0).toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** M-25: correo con el rol de pago individual del empleado. */
export function buildRolPagoEmail(empresa: string, periodo: string, line: Record<string, any>) {
  const filas: [string, unknown][] = [
    ['Sueldo del mes', line.sueldoMes], ['Horas extra', line.horasExtra], ['Otros ingresos', line.otrosIngresos],
    ['Décimo tercero pagado', line.decimoTerceroPagado], ['Décimo cuarto pagado', line.decimoCuartoPagado],
    ['Fondos de reserva pagados', line.fondosReservaPagado], ['Total ingresos', line.totalIngresos],
    ['Aporte personal IESS', line.aportePersonal ? -Math.abs(Number(line.aportePersonal)) : 0],
    ['Retención impuesto a la renta', line.retencionIr ? -Math.abs(Number(line.retencionIr)) : 0],
    ['Anticipos', line.anticipos ? -Math.abs(Number(line.anticipos)) : 0],
    ['Otros descuentos', line.otrosDescuentos ? -Math.abs(Number(line.otrosDescuentos)) : 0],
    ['NETO A RECIBIR', line.neto],
  ];
  const visibles = filas.filter(([, v]) => Number(v) !== 0 || true);
  const subject = `Tu rol de pago de ${periodo} · ${empresa}`;
  const html = `<!doctype html><html lang="es"><body style="font-family:Arial,sans-serif;color:#1f2937;line-height:1.5">
<p>Hola ${escapeHtml(String(line.nombre || ''))}, este es tu rol de pago de <strong>${escapeHtml(periodo)}</strong> en ${escapeHtml(empresa)}.</p>
<table style="border-collapse:collapse;min-width:320px">${visibles.map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0">${escapeHtml(k)}</td><td style="padding:4px 0;text-align:right">${money(v)}</td></tr>`).join('')}</table>
<p style="color:#6b7280;font-size:13px">Si algo no cuadra, avisa a quien lleva la nómina de tu empresa.</p>
</body></html>`;
  const text = [`Rol de pago ${periodo} · ${empresa}`, ...visibles.map(([k, v]) => `${k}: ${money(v)}`)].join('\n');
  return { subject, html, text };
}
