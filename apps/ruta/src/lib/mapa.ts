import type { Asociacion, Cliente, Deudor, Ubicacion } from './tipos';

/**
 * Mapa interactivo de cobro sobre el plano del mercado.
 *
 * Precisión honesta: el plano de César es un croquis sin escala y con zonas
 * aún por levantar. Los marcadores se ubican por asociación → pasillo →
 * bloque, con un desplazamiento pequeño según el número de local para que no
 * se encimen; NO es la posición exacta del local. La ruta sugerida ordena
 * por cercanía en el plano (vecino más cercano) y desempata con el orden de
 * recorrido del catálogo. Las distancias se dicen en pasillos, nunca en
 * metros, porque el plano no tiene escala verificada.
 */

/** Punto sobre el plano en porcentaje (0–100) del ancho/alto de la imagen. */
export type Punto = { x: number; y: number };

export type PosicionUsuaria = Punto & { fuente: 'manual' | 'gps'; precisionM?: number };

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

/**
 * Centros aproximados de cada pasillo sobre la imagen del plano (823×1600),
 * leídos de las franjas rotuladas del croquis. Clave: «asociación|pasillo»
 * normalizados. Los bloques de Pueblos Unidos se separan en `puntoUbicacion`.
 */
const CENTROS: Record<string, Punto> = {
  // Juan Montalvo: franja superior (transversales 7–8).
  'juan montalvo|las manzanas': { x: 17, y: 21 },
  'juan montalvo|las peras': { x: 26, y: 21 },
  'juan montalvo|las frutillas': { x: 35, y: 21 },
  'juan montalvo|las claudias': { x: 44, y: 21 },
  'juan montalvo|las moras': { x: 53, y: 21 },
  'juan montalvo|los duraznos': { x: 62, y: 21 },
  'juan montalvo|las uvas': { x: 71, y: 21 },
  'juan montalvo|capulies': { x: 80, y: 21 },
  // Unidad Nacional: franja morada (transversales 4–5). Las Rosas va aquí
  // por corrección de César (2026-12-24), aunque el croquis la rotula junto
  // a 22 de Enero.
  'unidad nacional|las rosas': { x: 35, y: 50 },
  'unidad nacional|los girasoles': { x: 44, y: 50 },
  'unidad nacional|las margaritas': { x: 53, y: 50 },
  'unidad nacional|los claveles': { x: 62, y: 50 },
  'unidad nacional|las gardenias': { x: 71, y: 50 },
  // 9 de Octubre: franja naranja (transversales 5–6). El Pasaje 1 aún no
  // está numerado en el plano: se agrupa al inicio de la franja, sin fingir
  // el local exacto.
  '9 de octubre|pasaje 1': { x: 21, y: 38 },
  '9 de octubre|pasaje 2': { x: 26, y: 38 },
  '9 de octubre|pasaje 3': { x: 35, y: 38 },
  '9 de octubre|pasaje 4': { x: 44, y: 38 },
  '9 de octubre|pasaje 5': { x: 53, y: 38 },
  '9 de octubre|pasaje 6': { x: 62, y: 38 },
  // 22 de Enero: franja crema, tres pasajes (corrección de César).
  '22 de enero|pasaje 1': { x: 13, y: 50 },
  '22 de enero|pasaje 2': { x: 20, y: 44 },
  '22 de enero|pasaje 3': { x: 29, y: 56 },
  // La Merced: franja rosada del borde derecho.
  'la merced|ventas varias': { x: 82, y: 30 },
  'la merced|comidas': { x: 82, y: 50 },
  // Pueblos Unidos: franjas azules; el bloque separa la fila en
  // `puntoUbicacion` (bloque 1 abajo, bloque 3 arriba).
  'pueblos unidos|ambato': { x: 15, y: 78 },
  'pueblos unidos|pelileo': { x: 24, y: 78 },
  'pueblos unidos|banos': { x: 33, y: 78 },
  'pueblos unidos|patate': { x: 42, y: 78 },
  'pueblos unidos|pillaro': { x: 51, y: 78 },
  'pueblos unidos|quero': { x: 60, y: 78 },
  'pueblos unidos|mocha': { x: 69, y: 78 },
  'pueblos unidos|quisapincha': { x: 78, y: 78 },
  // 6 de Junio: franja amarilla (transversales 3–4).
  '6 de junio|pasaje azul': { x: 38, y: 62 },
  '6 de junio|paraiso del jeans': { x: 47, y: 62 },
  '6 de junio|las palmas': { x: 56, y: 62 },
  '6 de junio|los nardos': { x: 62, y: 62 },
  '6 de junio|los nogales': { x: 71, y: 62 },
  // 15 de Agosto: franja verde.
  '15 de agosto|los pinos': { x: 62, y: 38 },
};

/** Carpa 1, patio de carpas: punto de partida si Johanna no marca posición. */
export const PUNTO_CARPA: Punto = { x: 88, y: 78 };

const limitar = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Orden de recorrido del catálogo: asociación, pasillo, bloque, local. */
export function indiceRecorrido(u: Ubicacion | null | undefined, catalogo: Asociacion[]): number {
  if (!u) return Number.MAX_SAFE_INTEGER;
  const ia = catalogo.findIndex((a) => a.id === u.asociacionId);
  if (ia < 0) return Number.MAX_SAFE_INTEGER;
  const ip = catalogo[ia].pasillos.findIndex((p) => p.id === u.pasilloId);
  const local = Number.parseInt(u.local, 10);
  return ia * 100000 + (ip < 0 ? 99 : ip) * 1000 + (u.bloque ?? 0) * 100 + (Number.isFinite(local) ? Math.min(local, 99) : 0);
}

/**
 * Punto del marcador para una ubicación. Sin ubicación conocida devuelve
 * null (no se inventa un sitio). Pasillo no rotulado en el croquis: se
 * agrupa en una retícula por orden de catálogo, declarado aproximado.
 */
export function puntoUbicacion(u: Ubicacion | null | undefined, catalogo: Asociacion[]): Punto | null {
  if (!u) return null;
  const aso = catalogo.find((a) => a.id === u.asociacionId);
  const pas = aso?.pasillos.find((p) => p.id === u.pasilloId);
  if (!aso || !pas) return null;
  let centro = CENTROS[`${norm(aso.nombre)}|${norm(pas.nombre)}`];
  if (!centro) {
    const ia = catalogo.indexOf(aso);
    const ip = aso.pasillos.indexOf(pas);
    centro = { x: 14 + (ip % 8) * 9, y: 16 + ia * 9 };
  }
  let { x, y } = centro;
  // Bloques: filas del croquis (1 abajo … 3 arriba en Pueblos Unidos).
  if (u.bloque && pas.bloques > 1) {
    y += (Math.ceil(pas.bloques / 2) - u.bloque) * 7;
  }
  // Desplazamiento pequeño por número de local: separa marcadores del mismo
  // pasillo sin afirmar la posición exacta.
  const local = Number.parseInt(u.local, 10);
  if (Number.isFinite(local) && local > 0) {
    const f = ((local % 60) / 60 - 0.5) * 6;
    y += f;
    x += ((local % 5) - 2) * 0.7;
  }
  return { x: limitar(x, 3, 97), y: limitar(y, 3, 97) };
}

/** Distancia en el plano; el alto pesa menos porque la imagen es vertical. */
export function distanciaPlano(a: Punto, b: Punto): number {
  const dx = a.x - b.x;
  const dy = (a.y - b.y) * 0.55;
  return Math.hypot(dx, dy);
}

/** Distancia dicha como la camina Johanna: pasillos, no metros. */
export function textoDistancia(desde: Punto, hasta: Punto): string {
  const d = distanciaPlano(desde, hasta);
  if (d < 4) return 'aquí mismo, en este pasillo';
  const pasillos = Math.max(1, Math.round(d / 9));
  return pasillos === 1 ? 'a 1 pasillo aprox.' : `a unos ${pasillos} pasillos aprox.`;
}

export type ParadaCobro = {
  deudor: Deudor;
  punto: Punto | null;
  /** 1 = siguiente cobro sugerido. */
  orden: number;
  /** Distancia en el plano desde la parada anterior (o desde la usuaria). */
  distancia: number;
  textoDistancia: string;
};

/**
 * Mejor ruta de cobro desde la posición actual: vecino más cercano sobre el
 * plano, desempate por orden de recorrido. Los saltados/visitados salen de
 * la ruta (quedan al final, sin número) y al cobrar —el deudor desaparece
 * del bootstrap o baja su saldo— la ruta se recalcula sola. Deudores sin
 * ubicación en el plano van después de los ubicados, en orden de recorrido.
 */
export function rutaCobro(args: {
  deudores: Deudor[];
  catalogo: Asociacion[];
  posicion: Punto;
  saltados?: ReadonlySet<string>;
}): ParadaCobro[] {
  const saltados = args.saltados ?? new Set<string>();
  const pendientes = args.deudores
    .filter((d) => d.saldo > 0 && !saltados.has(d.clienteId))
    .map((d) => ({ deudor: d, punto: puntoUbicacion(d.ubicacion, args.catalogo) }));
  const ubicados = pendientes.filter((p) => p.punto);
  const sinPunto = pendientes
    .filter((p) => !p.punto)
    .sort((a, b) => indiceRecorrido(a.deudor.ubicacion, args.catalogo) - indiceRecorrido(b.deudor.ubicacion, args.catalogo));

  const paradas: ParadaCobro[] = [];
  let desde: Punto = args.posicion;
  const quedan = [...ubicados];
  while (quedan.length > 0) {
    let mejor = 0;
    let mejorDist = Infinity;
    let mejorIndice = Infinity;
    quedan.forEach((p, i) => {
      const dist = distanciaPlano(desde, p.punto as Punto);
      const indice = indiceRecorrido(p.deudor.ubicacion, args.catalogo);
      if (dist < mejorDist - 0.01 || (Math.abs(dist - mejorDist) <= 0.01 && indice < mejorIndice)) {
        mejor = i;
        mejorDist = dist;
        mejorIndice = indice;
      }
    });
    const [elegida] = quedan.splice(mejor, 1);
    paradas.push({
      deudor: elegida.deudor,
      punto: elegida.punto,
      orden: paradas.length + 1,
      distancia: mejorDist,
      textoDistancia: textoDistancia(desde, elegida.punto as Punto),
    });
    desde = elegida.punto as Punto;
  }
  for (const p of sinPunto) {
    paradas.push({
      deudor: p.deudor,
      punto: null,
      orden: paradas.length + 1,
      distancia: Infinity,
      textoDistancia: 'sin ubicación en el plano',
    });
  }
  return paradas;
}

/** Cliente con su punto de marcador (null si no tiene ubicación). */
export function puntoCliente(c: Cliente, catalogo: Asociacion[]): Punto | null {
  return puntoUbicacion(c.ubicacion, catalogo);
}

/**
 * GPS → punto del plano, aproximado: el croquis no está georreferenciado,
 * así que se proyecta linealmente alrededor del centro del mercado y se
 * limita al plano. Dentro del mercado techado el GPS suele fallar; por eso
 * la posición manual «Estoy aquí» siempre puede corregirla.
 */
const CENTRO_MERCADO = { lat: -1.2695, lng: -78.6127 };
const ALCANCE = { lat: 0.0016, lng: 0.0016 };

export function puntoDesdeGps(lat: number, lng: number): Punto {
  return {
    x: limitar(50 + ((lng - CENTRO_MERCADO.lng) / ALCANCE.lng) * 42, 3, 97),
    y: limitar(50 - ((lat - CENTRO_MERCADO.lat) / ALCANCE.lat) * 42, 3, 97),
  };
}
