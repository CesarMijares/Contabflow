import Stripe from 'stripe';

let stripeClient: Stripe | null = null;

const STRIPE_PRICE_IDS = {
  basic: process.env.STRIPE_PRICE_BASIC_MONTHLY || 'price_basic_monthly',
  pro: process.env.STRIPE_PRICE_PRO_MONTHLY || 'price_pro_monthly',
};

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

export const PLANS = {
  trial: {
    name: 'Trial',
    price: 0,
    priceId: null,
    features: [
      '14 dias de prueba',
      'Funciones basicas',
      '1 empresa',
      'Hasta 50 asientos',
    ],
  },
  basic: {
    name: 'Basico',
    price: 1999,
    priceId: STRIPE_PRICE_IDS.basic,
    features: [
      'Funciones basicas completas',
      'Hasta 3 empresas',
      'Asientos ilimitados',
      'Soporte por email',
    ],
  },
  pro: {
    name: 'Profesional',
    price: 4999,
    priceId: STRIPE_PRICE_IDS.pro,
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
