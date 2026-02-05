import { PricingCards } from '@/components/pricing/pricing-cards';
import { Shield, Zap, Users } from 'lucide-react';

export default function PricingPage() {
  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 via-blue-50 to-purple-50">
      {/* Header */}
      <div className="pt-20 pb-12 px-4">
        <div className="max-w-4xl mx-auto text-center">
          <h1 className="text-5xl md:text-6xl font-bold mb-6 bg-gradient-to-r from-blue-600 via-purple-600 to-pink-600 bg-clip-text text-transparent">
            Planes y Precios
          </h1>
          <p className="text-xl text-gray-600 mb-4">
            Elige el plan perfecto para tu empresa y comienza a gestionar tu contabilidad hoy
          </p>
          <p className="text-lg text-gray-500">
            Todos los planes incluyen 14 días de prueba gratis • Cancela cuando quieras
          </p>
        </div>
      </div>

      {/* Pricing Cards */}
      <div className="pb-16">
        <PricingCards />
      </div>

      {/* Features */}
      <div className="py-16 bg-white/50 backdrop-blur-sm">
        <div className="max-w-7xl mx-auto px-4">
          <h2 className="text-3xl font-bold text-center mb-12">
            Todas las características incluidas
          </h2>
          
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <div className="text-center">
              <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-blue-100 mb-4">
                <Shield className="h-8 w-8 text-blue-600" />
              </div>
              <h3 className="text-xl font-semibold mb-2">Seguro y Confiable</h3>
              <p className="text-gray-600">
                Tus datos están protegidos con encriptación de nivel bancario
              </p>
            </div>
            
            <div className="text-center">
              <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-purple-100 mb-4">
                <Zap className="h-8 w-8 text-purple-600" />
              </div>
              <h3 className="text-xl font-semibold mb-2">Rápido y Eficiente</h3>
              <p className="text-gray-600">
                Procesa tus transacciones contables en segundos
              </p>
            </div>
            
            <div className="text-center">
              <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-pink-100 mb-4">
                <Users className="h-8 w-8 text-pink-600" />
              </div>
              <h3 className="text-xl font-semibold mb-2">Soporte Dedicado</h3>
              <p className="text-gray-600">
                Nuestro equipo está listo para ayudarte cuando lo necesites
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* FAQ */}
      <div className="py-16 px-4">
        <div className="max-w-3xl mx-auto">
          <h2 className="text-3xl font-bold text-center mb-12">
            Preguntas Frecuentes
          </h2>
          
          <div className="space-y-6">
            <div className="bg-white rounded-lg p-6 shadow-sm">
              <h3 className="font-semibold text-lg mb-2">
                ¿Puedo cambiar de plan en cualquier momento?
              </h3>
              <p className="text-gray-600">
                Sí, puedes actualizar o degradar tu plan en cualquier momento. Los cambios se reflejarán en tu próxima factura.
              </p>
            </div>
            
            <div className="bg-white rounded-lg p-6 shadow-sm">
              <h3 className="font-semibold text-lg mb-2">
                ¿Qué métodos de pago aceptan?
              </h3>
              <p className="text-gray-600">
                Aceptamos todas las principales tarjetas de crédito y débito a través de Stripe.
              </p>
            </div>
            
            <div className="bg-white rounded-lg p-6 shadow-sm">
              <h3 className="font-semibold text-lg mb-2">
                ¿Hay un periodo de prueba gratuito?
              </h3>
              <p className="text-gray-600">
                Sí, todos los planes incluyen 14 días de prueba gratis. No necesitas tarjeta de crédito para comenzar.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}