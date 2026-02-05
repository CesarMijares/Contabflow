import Stripe from 'stripe';

export const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
  apiVersion: '2024-12-18.acacia',
});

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
<<<<<<< HEAD
};
=======
};
>>>>>>> bc9a8422f1bf8f5b84828ff968cc40a2c8cceb8c
