/**
 * Vocabulario por rubro, provisional y acotado: la empresa demo de
 * restaurante («Restaurante — DEMO», sembrada desde el panel del admin)
 * muestra «Locales» y platos del día. Decisión de César (2026-12-26): sin
 * número de mesa; se atiende en el salón y el fiado se deja en los locales
 * del mercado, con las mismas asociaciones y pasillos de Johanna. Es
 * detección por nombre exacto documentada como provisional; el vocabulario
 * configurable por empresa queda como siguiente paso si la cliente de
 * enero firma. Ninguna otra empresa cambia: Ruta Mayorista sigue igual
 * para Johanna.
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
  esRestaurante: boolean;
};

export function vocabulario(nombreEmpresa: unknown): Vocabulario {
  if (esDemoRestaurante(nombreEmpresa)) {
    return {
      titulo: 'Restaurante · Salón',
      pestanaRuta: 'Locales',
      buscar: 'Buscar cliente o local…',
      lista: 'Clientes en orden de recorrido',
      registrar: '+ Registrar cliente del local',
      verPlano: 'Ver plano del mercado',
      ocultarPlano: 'Ocultar plano del mercado',
      esRestaurante: true,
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
    esRestaurante: false,
  };
}
