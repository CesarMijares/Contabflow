/**
 * PDF del resumen de planilla IESS (ítem 43). Se arma en el navegador con pdf-lib; no sale
 * del equipo del usuario.
 */
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { PayrollLine, PayrollTotals } from '@/lib/payroll';

const money = (n: number) => n.toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export async function iessSummaryPdf({
  empresa,
  ruc,
  periodo,
  lines,
  totals,
}: {
  empresa: string;
  ruc: string;
  periodo: string;
  lines: PayrollLine[];
  totals: PayrollTotals;
}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 842;
  const H = 595; // A4 horizontal
  const cols = [
    { t: 'Afiliado', w: 210, r: false },
    { t: 'Cédula', w: 90, r: false },
    { t: 'Días', w: 40, r: true },
    { t: 'Materia gravada', w: 95, r: true },
    { t: 'Personal', w: 80, r: true },
    { t: 'Patronal', w: 80, r: true },
    { t: 'F. reserva', w: 80, r: true },
    { t: 'Total', w: 87, r: true },
  ];
  let page = pdf.addPage([W, H]);
  let y = H - 50;
  const text = (raw: string, x: number, yy: number, size = 9, f = font, right = false, width = 0) => {
    // Helvetica estándar solo codifica WinAnsi: lo demás se reemplaza para que el PDF no falle.
    const s = raw.replace(/[^\x20-\x7E\u00A0-\u00FF\u2013\u2014\u00B7]/g, '?');
    const tw = f.widthOfTextAtSize(s, size);
    page.drawText(s, { x: right ? x + width - tw - 4 : x + 4, y: yy, size, font: f, color: rgb(0.06, 0.09, 0.16) });
  };
  const header = () => {
    text(`Resumen de planilla IESS · ${periodo}`, 36, y, 14, bold);
    y -= 16;
    text(`${empresa}${ruc ? ` · RUC ${ruc}` : ''}`, 36, y, 9);
    y -= 12;
    text('Para copiar al portal del IESS. Si no coincide con la planilla que genera el IESS, manda la del IESS.', 36, y, 8);
    y -= 22;
    let x = 36;
    page.drawRectangle({ x: 36, y: y - 4, width: W - 72, height: 16, color: rgb(0.95, 0.96, 0.98) });
    for (const c of cols) {
      text(c.t, x, y, 8, bold, c.r, c.w);
      x += c.w;
    }
    y -= 18;
  };
  header();
  const row = (values: string[], f = font) => {
    if (y < 50) {
      page = pdf.addPage([W, H]);
      y = H - 50;
      header();
    }
    let x = 36;
    values.forEach((v, i) => {
      text(v, x, y, 9, f, cols[i].r, cols[i].w);
      x += cols[i].w;
    });
    page.drawLine({ start: { x: 36, y: y - 5 }, end: { x: W - 36, y: y - 5 }, thickness: 0.4, color: rgb(0.89, 0.91, 0.94) });
    y -= 17;
  };
  for (const l of lines) {
    const total = l.aportePersonal + l.aportePatronal + l.fondosReservaIess;
    row([l.nombre.slice(0, 40), l.cedula, String(l.dias), money(l.base), money(l.aportePersonal), money(l.aportePatronal), l.fondosReservaIess ? money(l.fondosReservaIess) : '—', money(total)]);
  }
  row(['Total', '', '', money(totals.base), money(totals.aportePersonal), money(totals.aportePatronal), money(totals.fondosReservaIess), money(totals.iessPorPagar)], bold);
  return pdf.save();
}
