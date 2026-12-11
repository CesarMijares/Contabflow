/**
 * Formulario 107 por empleado (ítem 44): comprobante anual de retenciones en relación de
 * dependencia que el empleador entrega al trabajador. Se arma en el navegador con pdf-lib.
 * Usa los conceptos del formulario del SRI; los números de casillero no se imprimen porque no
 * están confirmados contra el formato oficial vigente.
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { RdepEmployee } from '@/lib/f103-rdep';

const money = (n: number) => (Number(n) || 0).toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const safe = (s: string) => String(s ?? '').replace(/[^\x20-\x7E -ÿ–—·]/g, '?');

function draw(page: PDFPage, font: PDFFont, s: string, x: number, y: number, size = 10, right?: number) {
  const t = safe(s);
  const w = font.widthOfTextAtSize(t, size);
  page.drawText(t, { x: right !== undefined ? right - w : x, y, size, font, color: rgb(0.06, 0.09, 0.16) });
}

export async function f107Pdf({ empresa, ruc, year, empleados }: { empresa: string; ruc: string; year: number; empleados: RdepEmployee[] }): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  for (const e of empleados) {
    const page = pdf.addPage([595, 842]);
    let y = 790;
    draw(page, bold, 'Formulario 107', 48, y, 16);
    y -= 18;
    draw(page, font, 'Comprobante de retenciones en la fuente del impuesto a la renta por ingresos del trabajo en relación de dependencia', 48, y, 8.5);
    y -= 26;
    const box = (titulo: string, filas: Array<[string, string]>) => {
      draw(page, bold, titulo, 48, y, 10);
      y -= 6;
      page.drawLine({ start: { x: 48, y }, end: { x: 547, y }, thickness: 0.8, color: rgb(0.8, 0.84, 0.9) });
      y -= 16;
      for (const [k, v] of filas) {
        draw(page, font, k, 56, y, 10);
        draw(page, bold, v, 0, y, 10, 539);
        y -= 7;
        page.drawLine({ start: { x: 56, y }, end: { x: 539, y }, thickness: 0.3, color: rgb(0.9, 0.92, 0.95) });
        y -= 12;
      }
      y -= 8;
    };
    box('Agente de retención (empleador)', [
      ['Razón social', empresa],
      ['RUC', ruc],
      ['Ejercicio fiscal', `01/01/${year} – 31/12/${year}`],
    ]);
    box('Trabajador', [
      ['Apellidos y nombres', e.nombre],
      ['Cédula', e.cedula],
      ['Meses con rol en el año', String(e.meses)],
    ]);
    box('Ingresos y deducciones', [
      ['Sueldos y salarios', money(e.sueldos)],
      ['Sobresueldos, comisiones, bonos y otros ingresos gravados', money(e.sobresueldos)],
      ['Décimo tercer sueldo (exento)', money(e.decimoTercero)],
      ['Décimo cuarto sueldo (exento)', money(e.decimoCuarto)],
      ['Fondos de reserva (exento)', money(e.fondosReserva)],
      ['(−) Aporte personal al IESS con este empleador', money(e.aportePersonal)],
      ['Base imponible gravada', money(e.baseImponible)],
    ]);
    box('Impuesto', [
      ['Impuesto a la renta causado', money(e.impuestoCausado)],
      ['(−) Rebaja por gastos personales', money(e.rebaja)],
      ['Impuesto a la renta neto', money(e.impuestoNeto)],
      ['Valor del impuesto retenido por este empleador', money(e.retenido)],
    ]);
    y -= 40;
    page.drawLine({ start: { x: 70, y }, end: { x: 260, y }, thickness: 0.6, color: rgb(0.3, 0.3, 0.3) });
    page.drawLine({ start: { x: 335, y }, end: { x: 525, y }, thickness: 0.6, color: rgb(0.3, 0.3, 0.3) });
    y -= 14;
    draw(page, font, 'Firma del agente de retención', 92, y, 9);
    draw(page, font, 'Firma del trabajador', 380, y, 9);
    draw(page, font, 'Generado con ContabFlow a partir de los roles de pago aprobados. Verifica los valores con el anexo RDEP presentado al SRI.', 48, 48, 7.5);
  }
  return pdf.save();
}
