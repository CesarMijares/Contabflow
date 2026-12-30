/** Resumen del día y PDF descargable desde el teléfono (sin librerías). */
export type ResumenDia = {
  fecha: string;
  items: Array<{ productoId: string; nombre: string; inicial: number; cargado: number; vendido: number; consumo: number; merma: number; finalEsperado: number; finalContado: number | null; diferenciaUnidades: number | null }>;
  inventarioInicial: number; inventarioFinalEsperado: number; inventarioFinalContado: number | null;
  unidadesVendidas: number; consumo: number; merma: number;
  ventasTotal: number; consumidorFinal: number; fiadoNuevo: number; cobradoVentas: number;
  cobrosFiado: number; gastos: number; porCobrar: number;
  efectivoEsperado: number; efectivoContado: number | null; diferenciaDinero: number | null;
  estadoDinero: string;
  deudores: Array<{ clienteNombre: string; saldo: number; ubicacionTexto?: string }>;
};
const fmt = (n: number) => `$${n.toFixed(2).replace('.', ',')}`;
export function lineasResumen(r: ResumenDia): string[] {
  const dif = r.diferenciaDinero;
  const estado = dif === null ? 'Sin contar efectivo'
    : dif === 0 ? 'Saldo cero: el dinero cuadra'
    : dif < 0 ? `Falta dinero: ${fmt(Math.abs(dif))}` : `Sobra dinero: ${fmt(dif)}`;
  return [
    'Resumen de venta de aguas', `Fecha: ${r.fecha}`, '',
    'INVENTARIO INICIAL',
    ...r.items.map((i) => `${i.nombre}: inicial ${i.inicial} · vendido ${i.vendido} · consumo ${i.consumo} · merma ${i.merma} · final esperado ${i.finalEsperado}${i.finalContado === null ? '' : ` · final contado ${i.finalContado}`}`),
    `Total inicial: ${r.inventarioInicial} · Total final esperado: ${r.inventarioFinalEsperado}${r.inventarioFinalContado === null ? '' : ` · Total final contado: ${r.inventarioFinalContado}`}`,
    '', 'VENTAS Y DINERO',
    `Venta consumidor final: ${fmt(r.consumidorFinal)}`,
    `Fiado nuevo: ${fmt(r.fiadoNuevo)}`,
    `Cobros de fiado: ${fmt(r.cobrosFiado)}`,
    `Gastos: ${fmt(r.gastos)}`,
    `Consumo: ${r.consumo} · Merma: ${r.merma}`,
    `Por cobrar total: ${fmt(r.porCobrar)}`,
    `Efectivo esperado: ${fmt(r.efectivoEsperado)}`,
    `Efectivo contado: ${r.efectivoContado === null ? 'sin contar' : fmt(r.efectivoContado)}`,
    estado, '', 'LISTADO DE QUIEN DEBE',
    ...(r.deudores.length ? r.deudores.map((d) => `${d.clienteNombre}: ${fmt(d.saldo)}${d.ubicacionTexto ? ` · ${d.ubicacionTexto}` : ''}`) : ['Nadie debe.']),
  ];
}
const esc = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
/** PDF simple de una o varias páginas, texto Helvetica, listo para compartir. */
export function pdfResumen(r: ResumenDia): Blob {
  const lineas = lineasResumen(r);
  const porPagina = 42;
  const paginas: string[][] = [];
  for (let i = 0; i < lineas.length; i += porPagina) paginas.push(lineas.slice(i, i + porPagina));
  const objetos: string[] = [];
  const add = (s: string) => { objetos.push(s); return objetos.length; };
  const fontId = 3;
  const pageIds: number[] = [];
  const contentIds: number[] = [];
  paginas.forEach((ls) => {
    const texto = ls.map((l, i) => `BT /F1 ${i === 0 ? 16 : 11} Tf 48 ${792 - i * 17} Td (${esc(l)}) Tj ET`).join('\n');
    contentIds.push(add(`<< /Length ${texto.length} >>\nstream\n${texto}\nendstream`));
  });
  paginas.forEach((_, i) => {
    pageIds.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Contents ${contentIds[i]} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >> >>`));
  });
  // Reordenar: 1 catálogo, 2 páginas, 3 fuente, luego contenidos y páginas ya creados.
  const cuerpo: string[] = [];
  cuerpo[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  cuerpo[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id + 3} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  cuerpo[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  objetos.forEach((o, i) => { cuerpo[i + 4] = o.replace(/\/Parent 2 0 R/, '/Parent 2 0 R'); });
  // Las páginas referencian contenidos con id corrido +3.
  contentIds.forEach((cid, i) => {
    const pid = pageIds[i] + 3;
    cuerpo[pid] = cuerpo[pid].replace(`/Contents ${cid} 0 R`, `/Contents ${cid + 3} 0 R`);
  });
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (let i = 1; i < cuerpo.length; i++) {
    offsets[i] = pdf.length;
    pdf += `${i} 0 obj\n${cuerpo[i]}\nendobj\n`;
  }
  const xref = pdf.length;
  pdf += `xref\n0 ${cuerpo.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < cuerpo.length; i++) pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${cuerpo.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new Blob([pdf], { type: 'application/pdf' });
}
export async function compartirPdfResumen(r: ResumenDia): Promise<void> {
  const blob = pdfResumen(r);
  const archivo = new File([blob], `resumen-ruta-${r.fecha}.pdf`, { type: 'application/pdf' });
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean; share?: (d: { files: File[]; title: string }) => Promise<void> };
  if (nav.canShare?.({ files: [archivo] }) && nav.share) {
    await nav.share({ files: [archivo], title: `Resumen de ruta ${r.fecha}` });
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = archivo.name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
