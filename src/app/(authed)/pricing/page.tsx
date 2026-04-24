import Link from 'next/link';
import { Shield, Zap, Users } from 'lucide-react';
import { PricingCards } from '@/components/pricing/pricing-cards';
import { Button } from '@/components/ui/button';

export default function PricingPage() {
  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 via-blue-50 to-purple-50">
      <div className="px-4 pb-12 pt-10">
        <div className="mx-auto max-w-4xl text-center">
          <h1 className="mb-6 bg-gradient-to-r from-blue-600 via-purple-600 to-pink-600 bg-clip-text text-5xl font-bold text-transparent md:text-6xl">
            Planes y Precios
          </h1>
          <p className="mb-4 text-xl text-gray-600">
            Elige el plan correcto para tu empresa y empieza a gestionar tu contabilidad hoy.
          </p>
          <p className="text-lg text-gray-500">
            Todos los planes incluyen 14 días de prueba gratis • Cancela cuando quieras
          </p>
        </div>
      </div>

      <div className="pb-16">
        <PricingCards />
        <div className="mx-auto mt-8 max-w-3xl px-4 text-center">
          <p className="mb-4 text-sm text-gray-600">
            Si prefieres depósito o transferencia, puedes reportar el pago manualmente para validación administrativa.
          </p>
          <Button asChild variant="outline">
            <Link href="/pricing/manual-payment">Reportar depósito o transferencia</Link>
          </Button>
        </div>
      </div>

      <div className="bg-white/50 py-16 backdrop-blur-sm">
        <div className="mx-auto max-w-7xl px-4">
          <h2 className="mb-12 text-center text-3xl font-bold">Todas las características incluidas</h2>

          <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
            <div className="text-center">
              <div className="mb-4 inline-flex h-16 w-16 items-center justify-center rounded-full bg-blue-100">
                <Shield className="h-8 w-8 text-blue-600" />
              </div>
              <h3 className="mb-2 text-xl font-semibold">Seguro y confiable</h3>
              <p className="text-gray-600">
                Tus datos están protegidos con encriptación de nivel bancario.
              </p>
            </div>

            <div className="text-center">
              <div className="mb-4 inline-flex h-16 w-16 items-center justify-center rounded-full bg-purple-100">
                <Zap className="h-8 w-8 text-purple-600" />
              </div>
              <h3 className="mb-2 text-xl font-semibold">Rápido y eficiente</h3>
              <p className="text-gray-600">Procesa tus transacciones contables en segundos.</p>
            </div>

            <div className="text-center">
              <div className="mb-4 inline-flex h-16 w-16 items-center justify-center rounded-full bg-pink-100">
                <Users className="h-8 w-8 text-pink-600" />
              </div>
              <h3 className="mb-2 text-xl font-semibold">Soporte dedicado</h3>
              <p className="text-gray-600">
                Nuestro equipo está listo para ayudarte cuando lo necesites.
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="px-4 py-16">
        <div className="mx-auto max-w-3xl">
          <h2 className="mb-12 text-center text-3xl font-bold">Preguntas frecuentes</h2>

          <div className="space-y-6">
            <div className="rounded-lg bg-white p-6 shadow-sm">
              <h3 className="mb-2 text-lg font-semibold">¿Puedo cambiar de plan en cualquier momento?</h3>
              <p className="text-gray-600">
                Sí. Puedes actualizar o bajar de plan en cualquier momento. Los cambios se reflejan en tu siguiente ciclo.
              </p>
            </div>

            <div className="rounded-lg bg-white p-6 shadow-sm">
              <h3 className="mb-2 text-lg font-semibold">¿Qué métodos de pago aceptan?</h3>
              <p className="text-gray-600">
                Aceptamos tarjetas por Stripe y también depósitos o transferencias con validación administrativa.
              </p>
            </div>

            <div className="rounded-lg bg-white p-6 shadow-sm">
              <h3 className="mb-2 text-lg font-semibold">¿Hay un período de prueba gratuito?</h3>
              <p className="text-gray-600">
                Sí. Todos los planes incluyen 14 días de prueba gratis. No necesitas tarjeta para comenzar.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
