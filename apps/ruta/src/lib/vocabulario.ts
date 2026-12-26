/**
 * Vocabulario por rubro, provisional y acotado: la empresa demo de
 * restaurante («Restaurante — DEMO», sembrada desde el panel del admin)
 * muestra «Mesas» en vez de «Ruta/Clientes». Es detección por nombre exacto
 * documentada como provisional; el vocabulario configurable por empresa
 * queda como siguiente paso si la cliente de enero firma. Ninguna otra
 * empresa cambia: Ruta Mayorista sigue igual para Johanna.
 */
export const NOMBRE_DEMO_RESTAURANTE = 'Restaurante — DEMO';

export function esDemoRestaurante(nombreEmpresa: unknown): boolean {
  return String(nombreEmpresa ?? '').trim() === NOMBRE_DEMO_RESTAURANTE;
}

export type Vocabulario = {
  titulo: string;
  pestanaRuta: string;
  buscar: string;
  lista: string;
  registrar: string;
  verPlano: string;
  ocultarPlano: string;
};

export function vocabulario(nombreEmpresa: unknown): Vocabulario {
  if (esDemoRestaurante(nombreEmpresa)) {
    return {
      titulo: 'Mesas · Restaurante',
      pestanaRuta: 'Mesas',
      buscar: 'Buscar mesa o cliente…',
      lista: 'Mesas y clientes en orden del salón',
      registrar: '+ Registrar mesa o cliente',
      verPlano: 'Ver plano del salón',
      ocultarPlano: 'Ocultar plano del salón',
    };
  }
  return {
    titulo: 'Ruta Mayorista',
    pestanaRuta: 'Ruta',
    buscar: 'Buscar cliente o local…',
    lista: 'Clientes en orden de recorrido',
    registrar: '+ Registrar cliente nuevo',
    verPlano: 'Ver plano del mercado',
    ocultarPlano: 'Ocultar plano del mercado',
  };
}
