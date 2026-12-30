/** Resumen del día y PDF visual descargable desde el teléfono (sin librerías).
 * Estructura: encabezado con marca y totales, cuerpo con inventario, dinero,
 * gráficos de barras y deudores, y conclusión con veredicto de conciliación. */
export type ResumenDia = {
  fecha: string;
  empresa?: string;
  vendedor?: string;
  estadoDia?: string;
  gastosDetalle?: Array<{ concepto: string; monto: number; metodo?: string }>;
  items: Array<{ productoId: string; nombre: string; inicial: number; cargado: number; vendido: number; consumo: number; merma: number; finalEsperado: number; finalContado: number | null; diferenciaUnidades: number | null }>;
  inventarioInicial: number; inventarioFinalEsperado: number; inventarioFinalContado: number | null;
  unidadesVendidas: number; consumo: number; merma: number;
  ventasTotal: number; consumidorFinal: number; fiadoNuevo: number; cobradoVentas: number;
  cobrosFiado: number; gastos: number; porCobrar: number;
  efectivoEsperado: number; efectivoContado: number | null; diferenciaDinero: number | null;
  estadoDinero: string;
  deudores: Array<{ clienteNombre: string; saldo: number; ubicacionTexto?: string }>;
};
const fmt = (n: number) => `${n < 0 ? '-' : ''}$${Math.abs(n).toFixed(2).replace('.', ',')}`;
export function veredictoResumen(r: ResumenDia): { titulo: string; detalle: string; tono: 'verde' | 'rojo' | 'ambar' | 'gris' } {
  const dif = r.diferenciaDinero;
  if (dif === null) return { titulo: 'Sin contar efectivo', detalle: 'Cuenta el efectivo al cerrar el día para saber si el saldo es cero, falta o sobra.', tono: 'gris' };
  if (dif === 0) return { titulo: 'Saldo cero', detalle: 'El dinero cuadra: el efectivo contado es igual al esperado.', tono: 'verde' };
  if (dif < 0) return { titulo: `Falta ${fmt(Math.abs(dif))}`, detalle: `El efectivo contado (${fmt(r.efectivoContado ?? 0)}) es menor que el esperado (${fmt(r.efectivoEsperado)}): revisa cobros de fiado no registrados, gastos sin anotar o ventas fiadas sin registrar.`, tono: 'rojo' };
  return { titulo: `Sobra ${fmt(dif)}`, detalle: `El efectivo contado (${fmt(r.efectivoContado ?? 0)}) es mayor que el esperado (${fmt(r.efectivoEsperado)}): revisa cobros de días anteriores o ventas sin registrar.`, tono: 'ambar' };
}
export function lineasResumen(r: ResumenDia): string[] {
  const v = veredictoResumen(r);
  return [
    'Ruta Mayorista · IATALENTHUB', 'Resumen de venta del día', `Fecha: ${r.fecha}`,
    ...(r.empresa ? [`Empresa: ${r.empresa}`] : []),
    ...(r.vendedor ? [`Vendió: ${r.vendedor}`] : []),
    '', 'ENCABEZADO · TOTALES DEL DÍA',
    `Llevó: ${r.inventarioInicial} · Vendió: ${r.unidadesVendidas} · Por cobrar: ${fmt(r.porCobrar)} · Efectivo esperado: ${fmt(r.efectivoEsperado)}`,
    '', 'DESARROLLO · INVENTARIO INICIAL Y FINAL',
    ...r.items.map((i) => `${i.nombre}: inicial ${i.inicial} · vendido ${i.vendido} · consumo ${i.consumo} · merma ${i.merma} · final esperado ${i.finalEsperado}${i.finalContado === null ? '' : ` · final contado ${i.finalContado}`}`),
    `Total inicial: ${r.inventarioInicial} · Total final esperado: ${r.inventarioFinalEsperado}${r.inventarioFinalContado === null ? '' : ` · Total final contado: ${r.inventarioFinalContado}`}`,
    '', 'DESARROLLO · VENTAS Y DINERO',
    `Venta consumidor final: ${fmt(r.consumidorFinal)}`,
    `Fiado nuevo: ${fmt(r.fiadoNuevo)}`,
    `Cobros de fiado: ${fmt(r.cobrosFiado)}`,
    `Gastos: ${fmt(r.gastos)}`,
    ...(r.gastosDetalle ?? []).map((g) => `  Gasto: ${g.concepto} ${fmt(g.monto)}${g.metodo ? ` (${g.metodo})` : ''}`),
    `Consumo: ${r.consumo} · Merma: ${r.merma}`,
    `Por cobrar total: ${fmt(r.porCobrar)}`,
    `Efectivo esperado: ${fmt(r.efectivoEsperado)}`,
    `Efectivo contado: ${r.efectivoContado === null ? 'sin contar' : fmt(r.efectivoContado)}`,
    '', 'DESARROLLO · LISTADO DE QUIEN DEBE',
    ...(r.deudores.length ? r.deudores.map((d) => `${d.clienteNombre}: ${fmt(d.saldo)}${d.ubicacionTexto ? ` · ${d.ubicacionTexto}` : ''}`) : ['Nadie debe.']),
    '', 'CONCLUSIÓN', v.titulo, v.detalle,
    ...(r.deudores.length ? [`Próximo paso: cobrar primero a ${[...r.deudores].sort((a, b) => b.saldo - a.saldo)[0].clienteNombre} (${fmt([...r.deudores].sort((a, b) => b.saldo - a.saldo)[0].saldo)}).`] : []),
    'Generado por ContabFlow · Ruta Mayorista',
  ];
}

/* ---------- PDF dibujado: bandas, tarjetas, tablas y barras ---------- */
/* WinAnsi: conserva tildes y ñ; cada carácter es un byte en el PDF. */
const esc = (s: string) => s.replace(/—/g, '\x97').replace(/–/g, '\x96').replace(/…/g, '\x85')
  .replace(/[^\x20-\x7E\x85\x96\x97\xA1-\xFF]/g, '')
  .replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
type RGB = [number, number, number];
const VERDE: RGB = [0.05, 0.42, 0.25];
const VERDE_CLARO: RGB = [0.88, 0.95, 0.90];
const GRIS: RGB = [0.35, 0.38, 0.40];
const GRIS_CLARO: RGB = [0.94, 0.95, 0.95];
const ROJO: RGB = [0.75, 0.12, 0.12];
const ROJO_CLARO: RGB = [0.98, 0.90, 0.90];
const AMBAR: RGB = [0.72, 0.45, 0.03];
const AMBAR_CLARO: RGB = [0.99, 0.94, 0.84];
const BLANCO: RGB = [1, 1, 1];
const NEGRO: RGB = [0.10, 0.12, 0.12];
const c = (rgb: RGB) => rgb.map((n) => n.toFixed(3)).join(' ');

class Lienzo {
  paginas: string[][] = [[]];
  y = 842;
  private ops() { return this.paginas[this.paginas.length - 1]; }
  nuevaPagina() { this.paginas.push([]); this.y = 800; }
  espacio(alto: number) { if (this.y - alto < 56) this.nuevaPagina(); }
  rect(x: number, yTop: number, w: number, h: number, relleno: RGB, borde?: RGB) {
    this.ops().push(`${c(relleno)} rg ${borde ? `${c(borde)} RG 0.7 w` : ''} ${x} ${yTop - h} ${w} ${h} re ${borde ? 'B' : 'f'}`);
  }
  texto(x: number, yTop: number, s: string, tam = 10, negrita = false, color: RGB = NEGRO) {
    this.ops().push(`BT /${negrita ? 'F2' : 'F1'} ${tam} Tf ${c(color)} rg ${x} ${yTop} Td (${esc(s)}) Tj ET`);
  }
  textoDer(xDer: number, yTop: number, s: string, tam = 10, negrita = false, color: RGB = NEGRO) {
    const ancho = esc(s).length * tam * (negrita ? 0.56 : 0.52);
    this.texto(xDer - ancho, yTop, s, tam, negrita, color);
  }
  linea(x1: number, x2: number, yTop: number, color: RGB = [0.85, 0.87, 0.87]) {
    this.ops().push(`${c(color)} RG 0.7 w ${x1} ${yTop} m ${x2} ${yTop} l S`);
  }
  barra(x: number, yTop: number, wMax: number, valor: number, max: number, color: RGB) {
    this.rect(x, yTop, wMax, 10, GRIS_CLARO);
    if (max > 0 && valor > 0) this.rect(x, yTop, Math.max(3, (valor / max) * wMax), 10, color);
  }
}

function partir(s: string, max: number): string[] {
  const palabras = s.split(' '); const lineas: string[] = []; let actual = '';
  for (const p of palabras) {
    if ((actual + ' ' + p).trim().length > max && actual) { lineas.push(actual); actual = p; }
    else actual = (actual + ' ' + p).trim();
  }
  if (actual) lineas.push(actual);
  return lineas;
}

export function pdfResumen(r: ResumenDia, generadoEn = new Date()): Blob {
  const L = new Lienzo();
  const X = 42; const W = 612 - X * 2;
  const v = veredictoResumen(r);
  const tonoColor = v.tono === 'verde' ? VERDE : v.tono === 'rojo' ? ROJO : v.tono === 'ambar' ? AMBAR : GRIS;
  const tonoFondo = v.tono === 'verde' ? VERDE_CLARO : v.tono === 'rojo' ? ROJO_CLARO : v.tono === 'ambar' ? AMBAR_CLARO : GRIS_CLARO;

  /* ENCABEZADO */
  L.rect(0, 842, 612, 108, VERDE);
  L.texto(X, 812, 'Ruta Mayorista · IATALENTHUB', 11, true, [0.75, 0.92, 0.82]);
  L.texto(X, 784, 'Resumen de venta del día', 24, true, BLANCO);
  L.texto(X, 764, `Fecha: ${r.fecha}${r.empresa ? `   ·   Empresa: ${r.empresa}` : ''}`, 10, false, BLANCO);
  L.texto(X, 750, `${r.vendedor ? `Vendió: ${r.vendedor}   ·   ` : ''}Estado: ${r.estadoDia ?? 'Día cerrado'}`, 10, false, BLANCO);
  L.textoDer(612 - X, 812, 'ContabFlow', 11, true, BLANCO);
  L.y = 722;
  const tarjetas: Array<[string, string]> = [
    ['LLEVÓ', `${r.inventarioInicial} unidades`],
    ['VENDIÓ', `${r.unidadesVendidas} · ${fmt(r.ventasTotal)}`],
    ['POR COBRAR', fmt(r.porCobrar)],
    ['EFECTIVO ESPERADO', fmt(r.efectivoEsperado)],
  ];
  const tw = (W - 24) / 4;
  tarjetas.forEach(([titulo, valor], i) => {
    const x = X + i * (tw + 8);
    L.rect(x, L.y, tw, 52, VERDE_CLARO, [0.70, 0.85, 0.75]);
    L.texto(x + 10, L.y - 18, titulo, 8, true, VERDE);
    L.texto(x + 10, L.y - 38, valor, 13, true, NEGRO);
  });
  L.y -= 74;

  const seccion = (titulo: string) => {
    L.espacio(34);
    L.rect(X, L.y, 5, 18, VERDE);
    L.texto(X + 12, L.y - 13, titulo, 13, true, VERDE);
    L.y -= 28;
  };

  /* DESARROLLO · inventario */
  seccion('Desarrollo · Inventario por producto');
  const cols: Array<[string, number, boolean]> = [
    ['Producto', 150, false], ['Inicial', 52, true], ['Vendido', 58, true],
    ['Consumo', 62, true], ['Merma', 48, true], ['Final esp.', 62, true], ['Final cont.', 66, true], ['Dif.', 30, true],
  ];
  const filaTabla = (celdas: string[], negrita: boolean, fondo?: RGB, color: RGB = NEGRO) => {
    L.espacio(20);
    if (fondo) L.rect(X, L.y, W, 18, fondo);
    let x = X;
    celdas.forEach((celda, i) => {
      const [, w, der] = cols[i];
      const txt = celda.length > 26 ? celda.slice(0, 25) + '…' : celda;
      if (der) L.textoDer(x + w - 4, L.y - 13, txt, 9.5, negrita, color);
      else L.texto(x + 4, L.y - 13, txt, 9.5, negrita, color);
      x += w;
    });
    L.y -= 18;
  };
  filaTabla(cols.map(([t]) => t), true, VERDE, BLANCO);
  r.items.forEach((i, idx) => filaTabla([
    i.nombre, String(i.inicial), String(i.vendido), String(i.consumo), String(i.merma),
    String(i.finalEsperado), i.finalContado === null ? '—' : String(i.finalContado),
    i.diferenciaUnidades === null ? '—' : (i.diferenciaUnidades > 0 ? `+${i.diferenciaUnidades}` : String(i.diferenciaUnidades)),
  ], false, idx % 2 ? GRIS_CLARO : BLANCO));
  filaTabla(['TOTAL', String(r.inventarioInicial), String(r.unidadesVendidas), String(r.consumo), String(r.merma),
    String(r.inventarioFinalEsperado), r.inventarioFinalContado === null ? '—' : String(r.inventarioFinalContado),
    r.inventarioFinalContado === null ? '—' : String(r.inventarioFinalContado - r.inventarioFinalEsperado)], true, VERDE_CLARO);
  L.y -= 8;

  /* Gráfico de unidades */
  L.espacio(76);
  L.texto(X, L.y - 10, 'Unidades del día', 10, true, GRIS); L.y -= 20;
  const maxU = Math.max(r.inventarioInicial, 1);
  const barrasU: Array<[string, number, RGB]> = [
    ['Vendido', r.unidadesVendidas, VERDE],
    ['Consumo + merma', r.consumo + r.merma, AMBAR],
    ['Sobrante contado', r.inventarioFinalContado ?? r.inventarioFinalEsperado, [0.25, 0.45, 0.75]],
  ];
  for (const [etiqueta, valor, color] of barrasU) {
    L.texto(X, L.y - 9, etiqueta, 9.5); L.barra(X + 130, L.y, 300, valor, maxU, color);
    L.texto(X + 440, L.y - 9, String(valor), 9.5, true); L.y -= 16;
  }
  L.y -= 6;

  /* DESARROLLO · dinero */
  seccion('Desarrollo · Ventas y dinero');
  const filasDinero: Array<[string, number, boolean]> = [
    ['Venta consumidor final (cobrada)', r.consumidorFinal, false],
    ['Fiado nuevo del día', r.fiadoNuevo, false],
    ['Cobros de fiado recibidos', r.cobrosFiado, false],
    ['Gastos del día', -r.gastos, false],
    ['Por cobrar total (queda debiendo)', r.porCobrar, true],
    ['Efectivo esperado en mano', r.efectivoEsperado, true],
    ['Efectivo contado al cerrar', r.efectivoContado ?? 0, true],
  ];
  const maxD = Math.max(...filasDinero.map(([, n]) => Math.abs(n)), 1);
  for (const [etiqueta, monto, negrita] of filasDinero) {
    L.espacio(20);
    L.texto(X + 4, L.y - 12, etiqueta, 10, negrita);
    L.barra(X + 250, L.y - 2, 150, Math.abs(monto), maxD, monto < 0 ? ROJO : VERDE);
    L.textoDer(X + W - 4, L.y - 12, etiqueta.startsWith('Efectivo contado') && r.efectivoContado === null ? 'sin contar' : fmt(monto), 10.5, negrita);
    L.y -= 19;
  }
  for (const g of r.gastosDetalle ?? []) {
    L.espacio(16);
    L.texto(X + 18, L.y - 11, `Gasto: ${g.concepto}${g.metodo ? ` (${g.metodo})` : ''}`, 9.5, false, GRIS);
    L.textoDer(X + W - 4, L.y - 11, fmt(g.monto), 9.5, false, GRIS);
    L.y -= 15;
  }
  L.y -= 6;

  /* DESARROLLO · deudores */
  seccion('Desarrollo · Listado de quién debe');
  if (!r.deudores.length) { L.texto(X + 4, L.y - 12, 'Nadie debe. Todo cobrado.', 10.5, true, VERDE); L.y -= 22; }
  [...r.deudores].sort((a, b) => b.saldo - a.saldo).forEach((d, idx) => {
    L.espacio(22);
    if (idx % 2) L.rect(X, L.y, W, 20, GRIS_CLARO);
    L.texto(X + 4, L.y - 14, `${idx + 1}. ${d.clienteNombre}`, 10.5, true);
    if (d.ubicacionTexto) L.texto(X + 210, L.y - 14, d.ubicacionTexto, 9.5, false, GRIS);
    L.textoDer(X + W - 4, L.y - 14, fmt(d.saldo), 11, true, ROJO);
    L.y -= 20;
  });
  L.y -= 10;

  /* CONCLUSIÓN */
  L.espacio(150);
  seccion('Conclusión');
  L.rect(X, L.y, W, 80, tonoFondo, tonoColor);
  L.texto(X + 16, L.y - 30, v.titulo, 22, true, tonoColor);
  partir(v.detalle, 92).slice(0, 2).forEach((linea, i) => L.texto(X + 16, L.y - 50 - i * 13, linea, 9.5, false, NEGRO));
  L.y -= 94;
  const primero = [...r.deudores].sort((a, b) => b.saldo - a.saldo)[0];
  const pasos = primero
    ? `Próximo paso: cobrar primero a ${primero.clienteNombre} (${fmt(primero.saldo)}${primero.ubicacionTexto ? `, ${primero.ubicacionTexto}` : ''}) y luego seguir la ruta de cobro por pasillo.`
    : 'Próximo paso: aperturar el siguiente día con el sobrante contado como inventario inicial.';
  partir(pasos, 96).forEach((linea) => { L.espacio(16); L.texto(X + 4, L.y - 11, linea, 10); L.y -= 15; });
  L.y -= 26;
  L.linea(X, X + 220, L.y); L.linea(X + W - 220, X + W, L.y);
  L.texto(X, L.y - 14, 'Firma de quien vendió', 9, false, GRIS);
  L.texto(X + W - 220, L.y - 14, 'Conformidad / revisión', 9, false, GRIS);

  /* Pie en cada página */
  const fechaGen = generadoEn.toLocaleString('es-EC', { dateStyle: 'medium', timeStyle: 'short' });
  L.paginas.forEach((ops, i) => {
    ops.push(`${c(GRIS)} RG 0.7 w ${X} 44 m ${X + W} 44 l S`);
    ops.push(`BT /F1 8.5 Tf ${c(GRIS)} rg ${X} 32 Td (${esc(`Generado por ContabFlow · Ruta Mayorista · ${fechaGen}`)}) Tj ET`);
    ops.push(`BT /F1 8.5 Tf ${c(GRIS)} rg ${X + W - 70} 32 Td (${esc(`Página ${i + 1} de ${L.paginas.length}`)}) Tj ET`);
  });

  /* Ensamblar objetos PDF */
  const objetos: string[] = [];
  objetos[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  const contentIds = L.paginas.map((_, i) => 5 + i * 2);
  const pageIds = L.paginas.map((_, i) => 6 + i * 2);
  objetos[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  objetos[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objetos[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  L.paginas.forEach((ops, i) => {
    const contenido = ops.join('\n');
    objetos[contentIds[i]] = `<< /Length ${contenido.length} >>\nstream\n${contenido}\nendstream`;
    objetos[pageIds[i]] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Contents ${contentIds[i]} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> >>`;
  });
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (let i = 1; i < objetos.length; i++) {
    offsets[i] = pdf.length;
    pdf += `${i} 0 obj\n${objetos[i]}\nendobj\n`;
  }
  const xref = pdf.length;
  pdf += `xref\n0 ${objetos.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < objetos.length; i++) pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objetos.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new Blob([Uint8Array.from(pdf, (ch) => ch.charCodeAt(0) & 0xff)], { type: 'application/pdf' });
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
