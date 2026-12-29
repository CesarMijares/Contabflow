import type { Asociacion, CargaItem, Cliente, Deudor, Producto } from './tipos';
import type { PosicionRecorrido } from './recorrido';

/**
 * Control por voz aprobado por César (2026-12-29): vocabulario cerrado y
 * dinámico desde los datos que la app ya conoce (productos, clientes,
 * asociaciones y pasillos reales). Consultar por voz es directo; registrar
 * una venta o un cobro SIEMPRE pasa por la tarjeta «Entendí esto» con
 * Registrar/Cancelar de 1 toque. Nunca se registra solo por voz.
 * Intérprete puro: se prueba sin micrófono ni pantalla.
 */

export type AccionVentaVoz = 'cobrado' | 'fiado' | 'deuna' | 'transferencia';

export type ItemVoz = { productoId: string; nombre: string; cantidad: number; precio: number };

export type ComandoVoz =
  | {
      tipo: 'venta';
      items: ItemVoz[];
      accion: AccionVentaVoz;
      clienteId: string | null;
      clienteNombre: string;
      esPaso: boolean;
      total: number;
      /** Deuna/transferencia necesitan número de transacción: se completa en la hoja de pago. */
      requiereTransaccion: boolean;
    }
  | { tipo: 'cobro'; clienteId: string; clienteNombre: string; monto: number | null; saldo: number }
  | { tipo: 'consulta-deudores'; asociacionId: string; pasilloId: string; todosBloques: boolean }
  | { tipo: 'buscar-cliente'; clienteId: string }
  | { tipo: 'cuanto-debe'; clienteId: string }
  | { tipo: 'cuanto-llevo' }
  | { tipo: 'cuanto-deben' }
  | { tipo: 'pasillo'; asociacionId: string; pasilloId: string }
  | { tipo: 'siguiente-local' }
  | { tipo: 'repetir' }
  | { tipo: 'deshacer' }
  | { tipo: 'no-esta' }
  | { tipo: 'saltar' }
  | { tipo: 'siguiente-cobro' }
  | { tipo: 'cancelar' }
  | { tipo: 'corregir' }
  | { tipo: 'ambiguo'; pregunta: string; opciones: Array<{ etiqueta: string; comando: ComandoVoz }> }
  | { tipo: 'no-entendido'; frase: string };

export type ContextoVoz = {
  productos: Producto[];
  clientes: Cliente[];
  deudores: Deudor[];
  asociaciones: Asociacion[];
  posicion: PosicionRecorrido;
};

/** Comandos que registran dinero: exigen tarjeta «Entendí esto». */
export function requiereConfirmacion(comando: ComandoVoz): boolean {
  return comando.tipo === 'venta' || comando.tipo === 'cobro';
}

/** ¿El navegador trae reconocimiento de voz? Sin él, la app sigue con toques. */
export function tieneReconocimientoVoz(win: unknown): boolean {
  if (!win || typeof win !== 'object') return false;
  const w = win as Record<string, unknown>;
  return typeof w.SpeechRecognition === 'function' || typeof w.webkitSpeechRecognition === 'function';
}

const NUMEROS: Record<string, number> = {
  un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6,
  siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13,
  catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18,
  diecinueve: 19, veinte: 20,
};

/* «con» y «sin» no son vacías: distinguen jamaica con dulce de sin dulce. */
const VACIAS = new Set(['de', 'la', 'el', 'las', 'los', 'don', 'dona', 'del', 'al', 'a', 'en', 'por', 'para']);

export function normalizarVoz(frase: string): string {
  return frase
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function singular(token: string): string {
  /* cafés→café, clientes→cliente, locales→local, jamaicas→jamaica */
  if (token.length > 4 && token.endsWith('es') && 'lrnd'.includes(token[token.length - 3])) {
    return token.slice(0, -2);
  }
  if (token.length > 3 && token.endsWith('s')) return token.slice(0, -1);
  return token;
}

function tokens(texto: string): string[] {
  return normalizarVoz(texto).split(' ').filter(Boolean);
}

function tokensUtiles(texto: string): string[] {
  return tokens(texto).filter((t) => !VACIAS.has(t)).map(singular);
}

/** Cantidad dicha: «media docena» 6, «una docena» 12, uno–veinte o dígitos. */
export function cantidadDicha(frase: string): number | null {
  const t = tokens(frase);
  const texto = t.join(' ');
  if (texto.includes('media docena')) return 6;
  if (texto.includes('docena')) return 12;
  for (const token of t) {
    if (/^\d+$/.test(token)) return Number(token);
    if (NUMEROS[token]) return NUMEROS[token];
  }
  return null;
}

type Coincidencia<T> = { valor: T; puntaje: number };

function buscarPorNombre<T extends { nombre: string }>(
  fraseTokens: string[],
  candidatos: T[],
): Coincidencia<T>[] {
  const frase = fraseTokens.map(singular);
  return candidatos
    .map((valor) => {
      const nombre = tokensUtiles(valor.nombre);
      if (nombre.length === 0) return { valor, puntaje: 0 };
      const presentes = nombre.filter((n) => frase.includes(n)).length;
      return { valor, puntaje: presentes / nombre.length };
    })
    .filter((c) => c.puntaje > 0)
    .sort((a, b) => b.puntaje - a.puntaje);
}

function buscarCliente(frase: string, clientes: Cliente[]): Coincidencia<Cliente>[] {
  /* El cliente suele ir tras «a»: «fiado a las mochilas». Si no, toda la frase. */
  const t = tokens(frase);
  const idx = t.lastIndexOf('a');
  const segmento = idx >= 0 && idx < t.length - 1 ? t.slice(idx + 1) : t;
  const utiles = segmento.filter((x) => !VACIAS.has(x));
  return buscarPorNombre(utiles, clientes);
}

function accionVenta(frase: string): AccionVentaVoz | null {
  const texto = ` ${normalizarVoz(frase)} `;
  if (texto.includes(' fiado ') || texto.includes(' a credito ') || texto.includes(' fiar ')) return 'fiado';
  if (texto.includes(' deuna ')) return 'deuna';
  if (texto.includes(' transferencia ')) return 'transferencia';
  if (texto.includes(' cobrado ') || texto.includes(' en efectivo ') || texto.includes(' efectivo ')) return 'cobrado';
  return null;
}

function posicionDicha(frase: string, ctx: ContextoVoz): PosicionRecorrido {
  const t = tokens(frase);
  let asociacionId = ctx.posicion.asociacionId;
  for (const aso of ctx.asociaciones) {
    const nombre = tokensUtiles(aso.nombre).filter((x) => !/^\d+$/.test(x));
    const numero = tokens(aso.nombre).find((x) => /^\d+$/.test(x));
    if (nombre.length > 0 && nombre.every((n) => t.map(singular).includes(n))) asociacionId = aso.id;
    if (numero && t.includes(numero) && nombre.some((n) => t.map(singular).includes(n))) asociacionId = aso.id;
  }
  const aso = ctx.asociaciones.find((a) => a.id === asociacionId);
  let pasilloId = asociacionId === ctx.posicion.asociacionId ? ctx.posicion.pasilloId : (aso?.pasillos[0]?.id ?? '');
  const idxPas = t.findIndex((x) => x === 'pasaje' || x === 'pasillo');
  if (idxPas >= 0) {
    const n = cantidadDicha(t.slice(idxPas + 1, idxPas + 3).join(' '));
    if (n) {
      const pas = aso?.pasillos.find((p) => tokens(p.nombre).includes(String(n)));
      if (pas) pasilloId = pas.id;
    }
  }
  return { asociacionId, pasilloId };
}

function comandoVenta(
  frase: string,
  ctx: ContextoVoz,
  producto: Producto,
  cantidad: number,
): ComandoVoz {
  const accion = accionVenta(frase) ?? 'cobrado';
  const esPaso = normalizarVoz(frase).includes('cliente de paso');
  let cliente: Cliente | null = null;
  if (!esPaso) {
    const coincidencias = buscarCliente(frase, ctx.clientes).filter((c) => c.puntaje >= 0.5);
    if (coincidencias.length > 1 && coincidencias[0].puntaje === coincidencias[1].puntaje) {
      return {
        tipo: 'ambiguo',
        pregunta: '¿A qué cliente?',
        opciones: coincidencias.slice(0, 4).map((c) => ({
          etiqueta: c.valor.nombre,
          comando: ventaConCliente(producto, cantidad, accion, c.valor),
        })),
      };
    }
    cliente = coincidencias[0]?.valor ?? null;
  }
  if (accion === 'fiado' && !cliente) {
    /* Fiado sin cliente identificado: no se inventa; se pide decirlo o tocarlo. */
    return { tipo: 'no-entendido', frase };
  }
  return ventaConCliente(producto, cantidad, accion, cliente);
}

function ventaConCliente(
  producto: Producto,
  cantidad: number,
  accion: AccionVentaVoz,
  cliente: Cliente | null,
): ComandoVoz {
  const total = Math.round(producto.precio * cantidad * 100) / 100;
  return {
    tipo: 'venta',
    items: [{ productoId: producto.id, nombre: producto.nombre, cantidad, precio: producto.precio }],
    accion,
    clienteId: cliente?.id ?? null,
    clienteNombre: cliente?.nombre ?? 'cliente de paso',
    esPaso: !cliente,
    total,
    requiereTransaccion: accion === 'deuna' || accion === 'transferencia',
  };
}

export function interpretarVoz(fraseCruda: string, ctx: ContextoVoz): ComandoVoz {
  const frase = normalizarVoz(fraseCruda);
  if (!frase) return { tipo: 'no-entendido', frase: fraseCruda };
  const texto = ` ${frase} `;

  /* Control */
  if (texto.includes(' cancelar ') || texto.includes(' cancela ')) return { tipo: 'cancelar' };
  if (texto.includes(' corregir ') || texto.includes(' corrige ')) return { tipo: 'corregir' };
  if (texto.includes(' deshacer ') || texto.includes(' deshaz ')) return { tipo: 'deshacer' };
  if (texto.includes(' repetir ') || texto.includes(' repite ')) return { tipo: 'repetir' };
  if (texto.includes(' cuanto llevo ')) return { tipo: 'cuanto-llevo' };
  if (texto.includes(' no esta ')) return { tipo: 'no-esta' };
  if (texto.includes(' siguiente local ')) return { tipo: 'siguiente-local' };
  if (texto.includes(' siguiente cobro ') || texto.trim() === 'siguiente') return { tipo: 'siguiente-cobro' };
  if (texto.includes(' saltar ') || texto.includes(' salta ')) return { tipo: 'saltar' };

  /* Consultas aprobadas */
  const esConsultaDeudores =
    texto.includes(' quienes me deben ') ||
    texto.includes(' clientes que me deben ') ||
    texto.includes(' deudores ') ||
    (texto.includes(' buscame ') && texto.includes(' deben '));
  if (esConsultaDeudores) {
    const pos = posicionDicha(frase, ctx);
    return {
      tipo: 'consulta-deudores',
      asociacionId: pos.asociacionId,
      pasilloId: pos.pasilloId,
      todosBloques: texto.includes(' todos los bloques ') || texto.includes(' todo los bloques '),
    };
  }
  if (texto.includes(' cuanto me deben ') || texto.includes(' total por cobrar ')) {
    return { tipo: 'cuanto-deben' };
  }
  if (texto.includes(' cuanto me debe ') || texto.includes(' cuanto debe ')) {
    const coincidencias = buscarCliente(frase, ctx.clientes).filter((c) => c.puntaje >= 0.5);
    if (coincidencias.length > 1 && coincidencias[0].puntaje === coincidencias[1].puntaje) {
      return {
        tipo: 'ambiguo',
        pregunta: '¿De qué cliente?',
        opciones: coincidencias.slice(0, 4).map((c) => ({
          etiqueta: c.valor.nombre,
          comando: { tipo: 'cuanto-debe' as const, clienteId: c.valor.id },
        })),
      };
    }
    if (coincidencias[0]) return { tipo: 'cuanto-debe', clienteId: coincidencias[0].valor.id };
    return { tipo: 'no-entendido', frase: fraseCruda };
  }
  if (texto.includes(' buscame ') || texto.includes(' busca ') || texto.includes(' buscar ')) {
    const coincidencias = buscarCliente(frase, ctx.clientes).filter((c) => c.puntaje >= 0.5);
    if (coincidencias.length > 1 && coincidencias[0].puntaje === coincidencias[1].puntaje) {
      return {
        tipo: 'ambiguo',
        pregunta: '¿Cuál cliente?',
        opciones: coincidencias.slice(0, 4).map((c) => ({
          etiqueta: c.valor.nombre,
          comando: { tipo: 'buscar-cliente' as const, clienteId: c.valor.id },
        })),
      };
    }
    if (coincidencias[0]) return { tipo: 'buscar-cliente', clienteId: coincidencias[0].valor.id };
    return { tipo: 'no-entendido', frase: fraseCruda };
  }

  /* Cobros: «cobró/pagó + cliente», «pagó todo», «pagó N dólares».
     Ojo: «cobrado» es acción de venta, no cobro de deuda. */
  if (/(^|\s)(cobro|pago|pagaron|cobraron)(\s|$)/.test(frase)) {
    const coincidencias = buscarCliente(frase, ctx.clientes).filter((c) => c.puntaje >= 0.5);
    if (coincidencias.length > 1 && coincidencias[0].puntaje === coincidencias[1].puntaje) {
      return {
        tipo: 'ambiguo',
        pregunta: '¿Quién pagó?',
        opciones: coincidencias.slice(0, 4).map((c) => ({
          etiqueta: c.valor.nombre,
          comando: cobroDe(c.valor, frase, ctx),
        })),
      };
    }
    const cliente = coincidencias[0]?.valor;
    if (cliente) return cobroDe(cliente, frase, ctx);
    return { tipo: 'no-entendido', frase: fraseCruda };
  }

  /* Recorrido: pasaje/pasillo N o asociación dicha */
  if (texto.includes(' pasaje ') || texto.includes(' pasillo ') || ctx.asociaciones.some((a) => {
    const nombre = tokensUtiles(a.nombre).filter((x) => !/^\d+$/.test(x));
    return nombre.length > 0 && nombre.every((n) => tokens(frase).map(singular).includes(n)) && !accionVenta(frase);
  })) {
    const pos = posicionDicha(frase, ctx);
    if (pos.asociacionId && pos.pasilloId) return { tipo: 'pasillo', ...pos };
  }

  /* Venta: producto del catálogo real + cantidad + acción + cliente */
  const productos = buscarPorNombre(tokens(frase), ctx.productos);
  const exactos = productos.filter((p) => p.puntaje === 1);
  const cantidad = cantidadDicha(frase) ?? 1;
  if (exactos.length === 1) return comandoVenta(frase, ctx, exactos[0].valor, cantidad);
  if (exactos.length > 1) {
    /* El nombre más largo manda: «jamaica con sábila» no es «sábila». */
    const ordenados = [...exactos].sort(
      (a, b) => tokensUtiles(b.valor.nombre).length - tokensUtiles(a.valor.nombre).length,
    );
    if (tokensUtiles(ordenados[0].valor.nombre).length > tokensUtiles(ordenados[1].valor.nombre).length) {
      return comandoVenta(frase, ctx, ordenados[0].valor, cantidad);
    }
  }
  const parciales = productos.filter((p) => p.puntaje >= 0.3);
  if (parciales.length > 0) {
    /* Forma corta ambigua: «jamaica» pregunta con botones grandes. */
    return {
      tipo: 'ambiguo',
      pregunta: '¿Cuál producto?',
      opciones: parciales.slice(0, 4).map((p) => ({
        etiqueta: p.valor.nombre,
        comando: comandoVenta(frase, ctx, p.valor, cantidad),
      })),
    };
  }

  return { tipo: 'no-entendido', frase: fraseCruda };
}

function cobroDe(cliente: Cliente, frase: string, ctx: ContextoVoz): ComandoVoz {
  const deudor = ctx.deudores.find((d) => d.clienteId === cliente.id);
  const saldo = deudor?.saldo ?? cliente.saldo;
  const texto = ` ${normalizarVoz(frase)} `;
  let monto: number | null = null;
  if (!texto.includes(' todo ') && !texto.includes(' toda ')) {
    const m = frase.match(/(\d+(?:[.,]\d+)?)\s*(dolares|dolar)?/);
    const dicho = cantidadDicha(frase);
    if (m && texto.includes(' dolar')) monto = Number(m[1].replace(',', '.'));
    else if (dicho && texto.includes(' dolar')) monto = dicho;
  }
  return { tipo: 'cobro', clienteId: cliente.id, clienteNombre: cliente.nombre, monto, saldo };
}

/** Deudores de un pasillo ordenados por bloque y local, para la consulta. */
export function deudoresDelPasillo(
  deudores: Deudor[],
  asociacionId: string,
  pasilloId: string,
): Deudor[] {
  return deudores
    .filter(
      (d) =>
        d.saldo > 0 &&
        d.ubicacion?.asociacionId === asociacionId &&
        d.ubicacion?.pasilloId === pasilloId,
    )
    .sort((a, b) => {
      const bloqueA = a.ubicacion?.bloque ?? 0;
      const bloqueB = b.ubicacion?.bloque ?? 0;
      if (bloqueA !== bloqueB) return bloqueA - bloqueB;
      return (a.ubicacion?.local ?? '').localeCompare(b.ubicacion?.local ?? '', 'es', { numeric: true });
    });
}

/** Resumen hablado/visible de lo que lleva, para «cuánto llevo». */
export function resumenLlevo(items: CargaItem[]): string {
  const quedan = items.filter((i) => i.restante > 0);
  if (quedan.length === 0) return 'No te queda carga registrada hoy.';
  return `Llevas ${quedan.map((i) => `${Math.max(0, i.restante)} ${i.nombre}`).join(', ')}.`;
}
