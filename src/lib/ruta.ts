
/** Tipos y reglas puras de Ruta Mayorista (Fase 1). Sin Firebase: testeable. */
export const RUTA_TIPOS = ['venta','abono','gasto','consumo','merma','cierre','traspaso','cliente','carga','producto','qr_deuna'] as const;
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
export type DeudorFactura={facturaId:string;clienteId:string;clienteNombre:string;saldo:number;numero?:string|null;fecha?:string;origen:string};
export function agruparDeudores(facturas:DeudorFactura[]){
 const map=new Map<string,{clienteId:string;clienteNombre:string;saldo:number;facturas:DeudorFactura[]}>();
 for(const f of facturas){if(cents(f.saldo)<=0)continue;const k=f.clienteId||f.clienteNombre;
  const g=map.get(k)??{clienteId:f.clienteId,clienteNombre:f.clienteNombre,saldo:0,facturas:[]};
  g.saldo=money(cents(g.saldo)+cents(f.saldo));g.facturas.push(f);map.set(k,g);}
 return [...map.values()];}
/**
 * Efectivo esperado en caja: solo entra/sale efectivo. Una transferencia o
 * Deuna no está en la caja física, así que no suma al cierre de efectivo.
 */
export function efectivoEsperadoRuta(ops:Array<Record<string,any>>){
 let total=0;
 for(const o of ops){
  if(o?.estado==='error'||clean(o?.detalle?.metodo,40).toLowerCase()!=='efectivo')continue;
  if(o.tipo==='venta')total+=cents(o.resultado?.pagado);
  else if(o.tipo==='abono')total+=cents(o.resultado?.monto??o.monto);
  else if(o.tipo==='gasto')total-=cents(o.monto);
 }
 return money(total);}
/** Decisión de idempotencia pura: si el UUID ya existe, se devuelve lo registrado. */
export function decisionIdempotente(existente:Record<string,any>|null|undefined){
 return existente?{duplicada:true,resultado:existente.resultado??null}:{duplicada:false,resultado:null};}

/** Fiado/parcial: sin ubicación del local no hay a dónde ir a cobrar. */
export function errorFiadoSinUbicacion(saldo:number,ubicacion:unknown):string|null{
 if(cents(saldo)<=0)return null;
 const u=(ubicacion??{}) as Record<string,unknown>;
 // El número de local es opcional: hay locales sin número visible.
 if(clean(u.asociacionId,80)&&clean(u.pasilloId,80))return null;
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
/** Saldo mostrado de la carga: nunca negativo. */
export function saldoCargaMostrado(item: Record<string, any> | null | undefined): number {
  return Math.max(0, restanteCarga(item) ?? 0);
}
