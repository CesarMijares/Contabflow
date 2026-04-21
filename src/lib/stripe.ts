import Stripe from 'stripe';
let stripeClient: Stripe | null = null;

export const getStripe = () => {
  if (!stripeClient) {
    const apiKey = process.env.STRIPE_SECRET_KEY;
    if (!apiKey) {
      throw new Error('STRIPE_SECRET_KEY is not set');
    }
    stripeClient = new Stripe(apiKey, {
      apiVersion: '2026-01-28.clover',
    });
  }

  return stripeClient;
};


// Planes de ContabFlow
export const PLANS = {
  trial: {
    name: 'Trial',
    price: 0,
    priceId: null, // No tiene precio en Stripe
    features: [
      '14 días de prueba',
      'Funciones básicas',
      '1 empresa',
      'Hasta 50 asientos',
    ],
  },
  basic: {
    name: 'Básico',
    price: 1999, // $19.99 en centavos
    priceId: 'price_basic_monthly', // Crear en Stripe Dashboard
    features: [
      'Funciones básicas completas',
      'Hasta 3 empresas',
      'Asientos ilimitados',
      'Soporte por email',
    ],
  },
  pro: {
    name: 'Profesional',
    price: 4999, // $49.99 en centavos
    priceId: 'price_pro_monthly', // Crear en Stripe Dashboard
    features: [
      'Todas las funciones',
      'Empresas ilimitadas',
      'Asientos ilimitados',
      'Soporte prioritario',
      'Reportes avanzados',
      'Multi-usuario',
    ],
  },
};
