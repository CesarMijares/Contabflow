
/** Tipos y reglas puras de Ruta Mayorista (Fase 1). Sin Firebase: testeable. */
export const RUTA_TIPOS = ['venta','abono','gasto','consumo','merma','cierre','traspaso','cliente','carga','producto','qr_deuna','anulacion','apertura','reapertura'] as const;
export type RutaTipo = (typeof RUTA_TIPOS)[number];
export const clean = (v: unknown, max = 200) => String(v ?? '').replace(/\s+/g,' ').trim().slice(0,max);
export const cents = (v: unknown) => Math.round((Number(v)||0)*100);
export const money = (c:number) => Math.round(c)/100;
export const roundMoney = (v:unknown) => money(cents(v));
export function uuidValido(v:unknown){return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(v??''));}
export function fechaValida(v:unknown){const s=String(v??'').slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s+'T12:00:00Z'))?s:null;}
export type RutaItemInput={productoId:string;cantidad:number;precioUnitario?:number;tarifaIva?:number};
export function parseItems(raw:unknown):RutaItemInput[]|{error:string}{
 if(!Array.isArray(raw)||!raw.length)return{error:'La operación necesita al menos un producto.'};
 if(raw.length>100)return{error:'Máximo 100 productos por operación.'};
 const map=new Map<string,RutaItemInput>();
 for(const x of raw){const productoId=clean(x?.productoId,80);const cantidad=Number(x?.cantidad);
  if(!productoId||!(cantidad>0)||cantidad>1e6)return{error:'Cada producto necesita productoId y cantidad mayor que cero.'};
  const prev=map.get(productoId);const item:RutaItemInput={productoId,cantidad:(prev?.cantidad??0)+cantidad};
  if(x?.precioUnitario!==undefined)item.precioUnitario=Number(x.precioUnitario);
  if(x?.tarifaIva!==undefined)item.tarifaIva=Number(x.tarifaIva);
  if(item.precioUnitario!==undefined&&!(item.precioUnitario>=0))return{error:'Precio unitario inválido.'};
  if(item.tarifaIva!==undefined&&!(item.tarifaIva>=0&&item.tarifaIva<=100))return{error:'Tarifa de IVA inválida.'};
  map.set(productoId,item);}
 return [...map.values()];}
export function ventaMontos(total:number,tipo:string,pagadoRaw:unknown):{pagado:number;saldo:number}|{error:string}{
 const t=cents(total);let pagado:number;
 if(tipo==='contado')pagado=t;else if(tipo==='fiado')pagado=0;
 else if(tipo==='parcial'){pagado=cents(pagadoRaw);if(pagado<=0||pagado>=t)return{error:'En venta parcial, pagado debe ser mayor que cero y menor que el total.'};}
 else return{error:'Tipo de venta inválido: contado, fiado o parcial.'};
 return{pagado:money(pagado),saldo:money(t-pagado)};}
export function metodoRuta(v:unknown){const m=clean(v,40).toLowerCase();
 if(['efectivo','transferencia','deuna','tarjeta_debito','tarjeta_credito','cheque'].includes(m))return m;
 return null;}
export function claveTransaccion(banco:unknown,numero:unknown){
 const b=clean(banco,60).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-');
 const n=clean(numero,80).toUpperCase().replace(/[^A-Z0-9]+/g,'');
 return b&&n?`${b}_${n}`:null;}
export type DeudorFactura={facturaId:string;clienteId:string;clienteNombre:string;saldo:number;numero?:string|null;fecha?:string;origen:string;detalle?:string};
/** Detalle corto de lo fiado para la tarjeta de cobro: «2 Jamaica · 1 Café» (máx. 3 ítems). */
export function detalleItemsFactura(items:unknown):string{
 if(!Array.isArray(items))return '';
 const partes=items
  .map((i:any)=>{const nombre=clean(i?.descripcion||i?.nombre,60);const cantidad=Number(i?.cantidad)||0;
   if(!nombre||!(cantidad>0))return '';
   const cant=Number.isInteger(cantidad)?String(cantidad):String(Math.round(cantidad*1000)/1000);
   return `${cant} ${nombre}`;})
  .filter(Boolean);
 if(!partes.length)return '';
 return partes.slice(0,3).join(' · ')+(partes.length>3?' …':'');}
export function agruparDeudores(facturas:DeudorFactura[]){
 const map=new Map<string,{clienteId:string;clienteNombre:string;saldo:number;facturas:DeudorFactura[]}>();
 for(const f of facturas){if(cents(f.saldo)<=0)continue;const k=f.clienteId||f.clienteNombre;
  const g=map.get(k)??{clienteId:f.clienteId,clienteNombre:f.clienteNombre,saldo:0,facturas:[]};
  g.saldo=money(cents(g.saldo)+cents(f.saldo));g.facturas.push(f);map.set(k,g);}
 return [...map.values()];}
/**
 * Efectivo esperado en caja: solo entra/sale efectivo. Una transferencia o
 * Deuna no está en la caja física, así que no suma al cierre de efectivo.
 *
 * Anulación («Deshacer» de una venta ya sincronizada): la venta anulada
 * SIGUE sumando en su fecha, porque ese efectivo entró a la caja ese día,
 * y la operación 'anulacion' resta lo pagado original en SU fecha, porque
 * es cuando el efectivo se devuelve. Mismo día: neto cero. Días distintos:
 * cada cierre cuadra con su caja. Saltar la venta anulada Y restar la
 * anulación contaría la devolución dos veces; por eso no se salta.
 */
export function efectivoEsperadoRuta(ops:Array<Record<string,any>>){
 let total=0;
 for(const o of ops){
  if(o?.estado==='error'||clean(o?.detalle?.metodo,40).toLowerCase()!=='efectivo')continue;
  if(o.tipo==='venta')total+=cents(o.resultado?.pagado);
  else if(o.tipo==='anulacion')total-=cents(o.resultado?.pagado??o.detalle?.pagado);
  else if(o.tipo==='abono')total+=cents(o.resultado?.monto??o.monto);
  else if(o.tipo==='gasto')total-=cents(o.monto);
 }
 return money(total);}

/**
 * Decisión pura del reverso seguro de una venta de ruta ya sincronizada
 * («Deshacer»): solo se anula una venta de ruta en borrador, sin enviar al
 * SRI, sin cuenta por cobrar y sin abonos posteriores, y solo la deshace
 * quien la vendió o un owner/admin. Todo lo demás se corrige en ContabFlow
 * (nota de crédito, etc.), nunca borrando a ciegas. El servidor lee la
 * operación y la factura y pasa aquí los datos; esta función no toca
 * Firebase y es la que prueban los tests.
 */
export type CodigoAnulacionVenta =
  | 'VENTA_NO_ENCONTRADA' | 'VENTA_YA_ANULADA' | 'VENTA_CON_ABONOS'
  | 'VENTA_NO_ANULABLE' | 'SIN_PERMISO';
export type DecisionAnulacionVenta =
  | { anulable: true }
  | { anulable: false; codigo: CodigoAnulacionVenta; status: number; error: string };
export function decisionAnulacionVenta(args: {
  operacion: Record<string, any> | null | undefined;
  factura: Record<string, any> | null | undefined;
  tieneCuentaPorCobrar: boolean;
  actorUid: string;
  actorRole: string;
}): DecisionAnulacionVenta {
  const no = (codigo: CodigoAnulacionVenta, status: number, error: string): DecisionAnulacionVenta =>
    ({ anulable: false, codigo, status, error });
  const op = args.operacion;
  if (!op) return no('VENTA_NO_ENCONTRADA', 404,
    'Esa venta no está registrada en ContabFlow; si sigue en la cola del teléfono, retírala desde ahí.');
  if (op.tipo !== 'venta') return no('VENTA_NO_ANULABLE', 409,
    'Esa operación no es una venta de ruta y no se puede deshacer desde aquí.');
  const rol = clean(args.actorRole, 40).toLowerCase();
  if (clean(op.uid, 80) !== clean(args.actorUid, 80) && rol !== 'owner' && rol !== 'admin') {
    return no('SIN_PERMISO', 403,
      'Esa venta la registró otra persona; solo quien la vendió o un administrador puede deshacerla.');
  }
  if (op.estado === 'anulada') return no('VENTA_YA_ANULADA', 409, 'Esa venta ya fue anulada; no se anuló dos veces.');
  if (op.estado !== 'registrada') return no('VENTA_NO_ANULABLE', 409,
    'Esa venta no quedó registrada correctamente; revísala en ContabFlow antes de corregirla.');
  const f = args.factura;
  if (!f) return no('VENTA_NO_ANULABLE', 409,
    'No se encontró la factura de esa venta en ContabFlow; revísala ahí antes de corregirla.');
  if (clean(f.estado, 40).toLowerCase() === 'anulada') return no('VENTA_YA_ANULADA', 409,
    'La factura de esa venta ya está anulada; no se anuló dos veces.');
  if (f.canal !== 'ruta') return no('VENTA_NO_ANULABLE', 409,
    'Esa factura no es de ruta; corrígela en ContabFlow, no con Deshacer.');
  if (clean(f.estado, 40) !== 'Borrador' || clean(f.estadoSRI, 40).toLowerCase() !== 'no enviado') {
    return no('VENTA_NO_ANULABLE', 409,
      'La factura ya fue emitida o autorizada en el SRI; corrígela con una nota de crédito en ContabFlow, no con Deshacer.');
  }
  if (args.tieneCuentaPorCobrar) return no('VENTA_NO_ANULABLE', 409,
    'Esa venta ya tiene cuenta por cobrar en ContabFlow; corrígela ahí, no con Deshacer.');
  // cobrosRuta parte en lo pagado al vender; si creció, hubo abonos
  // posteriores y deshacer dejaría esos cobros sin venta que los respalde.
  if (cents(f.cobrosRuta) > cents(op.resultado?.pagado)) return no('VENTA_CON_ABONOS', 409,
    'Esa venta ya recibió abonos después de registrada; no se puede deshacer. Corrígela en ContabFlow.');
  return { anulable: true };
}
/** Decisión de idempotencia pura: si el UUID ya existe, se devuelve lo registrado. */
export function decisionIdempotente(existente:Record<string,any>|null|undefined){
 return existente?{duplicada:true,resultado:existente.resultado??null}:{duplicada:false,resultado:null};}

/** Fiado/parcial: sin ubicación del local no hay a dónde ir a cobrar. */
export function errorFiadoSinUbicacion(saldo:number,ubicacion:unknown):string|null{
 if(cents(saldo)<=0)return null;
 const u=(ubicacion??{}) as Record<string,unknown>;
 // El número de local es opcional: hay locales sin número visible.
 if(clean(u.asociacionId,80)&&clean(u.pasilloId,80))return null;
 // Fuera del mayorista: ubicación libre con referencia (barrio, calle,
 // negocio) en vez de asociación/pasillo; dentro sigue exigiendo ambos.
 if(u.fueraMayorista===true&&clean(u.referencia,160))return null;
 return 'El fiado necesita la ubicación del local (asociación y pasillo) para poder cobrarlo.';
}

/**
 * Stock que manda en una salida de ruta (venta, consumo, merma).
 *
 * La carga del día es lo que la persona lleva físicamente: si el producto
 * está en su carga de hoy, lo vendible es el restante de esa carga
 * (cargado + traspasos − vendido − consumo − merma), la misma regla que
 * ya usa la PWA para mostrar la lista. Si no está en la carga, manda el
 * stock de inventario, como siempre.
 *
 * El inventario solo descuenta lo que tiene: la carga no mueve
 * inventario al registrarse, así que una carga puede superar la
 * existencia registrada (producto creado sin stock inicial, existencia
 * no repuesta). Ese faltante lo cubre la carga física y queda
 * registrado aparte (`faltanteInventario`), nunca como stock negativo
 * silencioso ni con doble descuento. La política general de stock
 * negativo (M-23) no cambia: sin carga que lo cubra, la salida se
 * rechaza igual que hoy.
 */
export type DecisionStockRuta = {
  disponible: number;
  alcanza: boolean;
  enCarga: boolean;
  descuentoInventario: number;
  faltanteInventario: number;
};
const qty6 = (n: unknown) => Math.round((Number(n) || 0) * 1e6) / 1e6;
export function restanteCarga(item: Record<string, any> | null | undefined): number | null {
  if (!item) return null;
  return qty6((Number(item.cargado) || 0) + (Number(item.traspasoNeto) || 0)
    - (Number(item.vendido) || 0) - (Number(item.consumo) || 0) - (Number(item.merma) || 0));
}
export function decisionStockRuta(args: {
  stockInventario: number;
  cargaRestante: number | null;
  cantidad: number;
}): DecisionStockRuta {
  const cantidad = qty6(args.cantidad);
  const inventario = qty6(args.stockInventario);
  const enCarga = args.cargaRestante !== null && args.cargaRestante !== undefined;
  const disponible = enCarga ? Math.max(0, qty6(args.cargaRestante)) : inventario;
  const alcanza = disponible + 1e-6 >= cantidad;
  const descuentoInventario = alcanza ? Math.min(cantidad, Math.max(0, inventario)) : 0;
  return {
    disponible, alcanza, enCarga,
    descuentoInventario: qty6(descuentoInventario),
    faltanteInventario: alcanza ? qty6(cantidad - descuentoInventario) : 0,
  };
}

export type CargaItemRuta = { nombre: string; cargado: number; vendido: number; consumo: number; merma: number; traspasoNeto: number };
/**
 * Aplica cambios a la carga del día acumulando: cargar 8 y luego 3 del
 * mismo producto deja cargado 11. Si al registrar una carga el restante
 * quedaría negativo (se vendió antes de que la carga quedara registrada,
 * p. ej. la primera carga no entró y la segunda sí), el cargado se
 * reconcilia para que el restante sea lo recién cargado: vendido 8 +
 * carga 3 ⇒ cargado 11, quedan 3. El saldo de la carga nunca es negativo.
 */
export function aplicarCambiosCarga(
  itemsPrevios: Record<string, CargaItemRuta>,
  cambios: Array<{ productoId: string; nombre: string; campo: keyof Omit<CargaItemRuta, 'nombre'>; delta: number }>,
): Record<string, CargaItemRuta> {
  const items: Record<string, CargaItemRuta> = { ...itemsPrevios };
  for (const c of cambios) {
    const item = { ...(items[c.productoId] ?? { nombre: c.nombre, cargado: 0, vendido: 0, consumo: 0, merma: 0, traspasoNeto: 0 }) };
    item.nombre = c.nombre || item.nombre;
    item[c.campo] = qty6((item[c.campo] || 0) + c.delta);
    if (c.campo === 'cargado') {
      const restante = restanteCarga(item) ?? 0;
      if (restante < 0) item.cargado = qty6(item.cargado - restante + c.delta);
    }
    items[c.productoId] = item;
  }
  return items;
}
/**
 * Existencia tras registrar una carga del día: cargar en Ruta es la
 * entrada del stock (paso 1), así que suma a productos.cantidad una
 * sola vez; la venta descuenta después solo lo vendido. Sin esta suma
 * el inventario se drenaba a cero con cada venta aunque el stock
 * físico estuviera cargado.
 */
export function existenciaTrasCargaRuta(existencia: number, cargado: number): number {
  return qty6((Number(existencia) || 0) + Math.max(0, Number(cargado) || 0));
}
/** Saldo mostrado de la carga: nunca negativo. */
export function saldoCargaMostrado(item: Record<string, any> | null | undefined): number {
  return Math.max(0, restanteCarga(item) ?? 0);
}

/** Fecha anterior (AAAA-MM-DD) sin depender de la zona del servidor. */
export function fechaAnteriorRuta(fecha: string): string {
  const [a, m, d] = fecha.split('-').map(Number);
  const f = new Date(Date.UTC(a, (m || 1) - 1, d || 1));
  f.setUTCDate(f.getUTCDate() - 1);
  return f.toISOString().slice(0, 10);
}

export type CargaCandidataRuta = {
  docId: string; fecha: string; uid: string; estadoDia?: string;
  items: Record<string, CargaItemRuta>;
};
/**
 * Qué carga manda para vender un producto. La carga se guarda por
 * fecha+persona, pero el trabajo real cruza esos bordes: Johanna carga y
 * César factura con su sesión, o se carga en la noche y la venta entra
 * pasada la medianoche con fecha nueva. En ambos casos la carga existía
 * y la venta validaba contra inventario, rechazando con stock físico
 * en mano (venta $13 de JAMAICA CON DULCE, 2026-12-30 00:05). Prioridad:
 * mi carga de hoy, carga de hoy de otra persona de la empresa, mi carga
 * de ayer sin cerrar, carga de ayer sin cerrar de otra persona. Un día
 * cerrado nunca presta su carga.
 */
export function elegirCargaRuta(
  candidatas: CargaCandidataRuta[],
  args: { productoId: string; fecha: string; uid: string },
): CargaCandidataRuta | null {
  const ayer = fechaAnteriorRuta(args.fecha);
  const conProducto = candidatas.filter((c) =>
    c.estadoDia !== 'cerrado' && c.items && args.productoId in c.items
    && (c.fecha === args.fecha || c.fecha === ayer));
  const prioridad = (c: CargaCandidataRuta) =>
    c.fecha === args.fecha && c.uid === args.uid ? 0
      : c.fecha === args.fecha ? 1
        : c.uid === args.uid ? 2 : 3;
  return conProducto.sort((a, b) => prioridad(a) - prioridad(b))[0] ?? null;
}

/** Error de stock accionable: cuánto hay y cuánto se pidió, siempre. */
export function mensajeStockInsuficienteRuta(args: {
  nombre: string; disponible: number; pedido: number; enCarga: boolean;
}): string {
  const donde = args.enCarga ? 'en tu carga' : 'en inventario';
  return `No hay stock suficiente de ${args.nombre} ${donde}: quedan ${qty6(args.disponible)} y se pidieron ${qty6(args.pedido)}. Carga más en Hoy (paso 1) y reintenta; la venta queda en cola sin duplicarse.`;
}
