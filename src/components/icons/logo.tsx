// src/components/icons/logo.tsx
import Image from 'next/image';
import React from 'react';

interface LogoProps {
  /** Ancho de la imagen en píxeles */
  width?: number;
  /** Alto de la imagen en píxeles */
  height?: number;
  /** Clases CSS adicionales */
  className?: string;
  /** Mostrar la imagen en modo "fill" (llena el contenedor padre) */
  fill?: boolean;
  /** Prioridad de carga (para LCP) */
  priority?: boolean;
  /** Tamaño de la imagen (conveniencia) */
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

/**
 * Componente Logo de ContabFlow
 * Utiliza la imagen PNG ubicada en: public/imagenes/banner_contabflow.png
 */
export function Logo({ 
  width, 
  height, 
  className = '', 
  fill = false,
  priority = false,
  size
}: LogoProps) {
  // Tamaños predefinidos para conveniencia
  const sizeMap = {
    sm: { width: 120, height: 46 },   // 120x46 manteniendo relación ~2.6:1
    md: { width: 200, height: 77 },   // 200x77
    lg: { width: 293, height: 113 },  // Tamaño original aproximado
    xl: { width: 400, height: 154 },  // 400x154
  };

  // Si se especifica un tamaño predefinido, usar esos valores
  const dimensions = size 
    ? sizeMap[size] 
    : { width: width || 293, height: height || 113 };

  if (fill) {
    return (
      <div className={`relative ${className}`} style={{ width: '100%', height: '100%' }}>
        <Image
          src="/imagenes/banner_contabflow.png"
          alt="ContabFlow - Automatiza tu contabilidad"
          fill
          className="object-contain"
          priority={priority}
          sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
        />
      </div>
    );
  }

  return (
    <div className={`relative ${className}`}>
      <Image
        src="/imagenes/banner_contabflow.png"
        alt="ContabFlow - Automatiza tu contabilidad"
        width={dimensions.width}
        height={dimensions.height}
        className="object-contain"
        priority={priority}
      />
    </div>
  );
}

/**
 * Logo con Texto incluido (opcional)
 * Si necesitas el logo junto con el texto como parte de la misma imagen
 */
export function LogoWithText({ 
  width = 293, 
  height = 113, 
  className = '',
  priority = false 
}: LogoProps) {
  return (
    <div className={`relative ${className}`}>
      <Image
        src="/imagenes/banner_contabflow.png"
        alt="ContabFlow - Automatiza tu contabilidad"
        width={width}
        height={height}
        className="object-contain"
        priority={priority}
      />
    </div>
  );
}

/**
 * Logo responsivo para usar en diferentes contextos
 */
export function ResponsiveLogo({ className = '' }: { className?: string }) {
  return (
    <div className={`relative w-full max-w-[293px] h-auto aspect-[293/113] ${className}`}>
      <Image
        src="/imagenes/banner_contabflow.png"
        alt="ContabFlow - Automatiza tu contabilidad"
        fill
        className="object-contain"
        priority
        sizes="(max-width: 640px) 200px, (max-width: 768px) 250px, 293px"
      />
    </div>
  );
}

/**
 * Logo para usar en botones o elementos pequeños
 */
export function LogoIcon({ size = 40 }: { size?: number }) {
  return (
    <div className="relative">
      <Image
        src="/imagenes/banner_contabflow.png"
        alt="ContabFlow"
        width={size}
        height={size * 0.386} // Relación de aspecto 113/293 ≈ 0.386
        className="object-contain"
      />
    </div>
  );
}
