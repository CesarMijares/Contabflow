import { PricingCards } from '@/components/pricing/pricing-cards';

export default function PricingPage() {
  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 to-blue-50 py-12 px-4">
      <div className="max-w-7xl mx-auto">
        <div className="text-center mb-12">
          <h1 className="text-4xl font-bold text-gray-900 mb-4">
            Planes y Precios
          </h1>
          <p className="text-xl text-gray-600">
            Elige el plan perfecto para tu empresa
          </p>
        </div>

        <PricingCards />

        <div className="mt-12 text-center text-sm text-gray-500">
          <p>Todos los planes incluyen 14 días de prueba gratis</p>
          <p>Puedes cancelar en cualquier momento</p>
        </div>
      </div>
    </div>
  );
}
