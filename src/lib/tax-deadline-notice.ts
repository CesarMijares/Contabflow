import type { Deadline } from '@/lib/tax-calendar';
import { escapeHtml } from '@/lib/email';
import { siteUrl } from '@/lib/site-url';

export const TAX_REMINDER_DAYS = [3, 1, 0] as const;
const clean = (v: unknown) => String(v ?? '').trim();

export function vencimientosPorAvisar(deadlines: Deadline[]): Deadline[] {
  return deadlines.filter((d) => (TAX_REMINDER_DAYS as readonly number[]).includes(d.diasRestantes));
}

export function buildTaxReminder(empresa: string, items: Deadline[]) {
  const lineas = items.map((d) => {
    const cuando = d.diasRestantes === 0 ? 'vence hoy' : d.diasRestantes === 1 ? 'vence mañana' : `vence en ${d.diasRestantes} días`;
    return `${d.titulo} (${d.periodo}) ${cuando}: ${d.vence}.`;
  });
  const subject = items.some((d) => d.diasRestantes === 0)
    ? `Hoy vence una declaración de ${empresa}`
    : `Declaración por vencer de ${empresa}`;
  const href = `${siteUrl()}/estudio`;
  const html = `<!doctype html><html lang="es"><body style="font-family:Arial,sans-serif;color:#1f2937;line-height:1.5">
<p>En <strong>${escapeHtml(empresa)}</strong> se acerca:</p>
<ul>${lineas.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ul>
<p>Confirma la fecha en SRI en línea; puede haber prórrogas o casos especiales.</p>
<p><a href="${escapeHtml(href)}" style="display:inline-block;padding:10px 16px;background:#2563eb;color:#fff;border-radius:8px;text-decoration:none">Abrir mi estudio</a></p>
</body></html>`;
  return { subject, html, text: [...lineas, `Abrir mi estudio: ${href}`].join('\n\n') };
}

