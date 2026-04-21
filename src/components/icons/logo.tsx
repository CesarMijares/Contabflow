// src/components/icons/logo.tsx
import Image from 'next/image';
import React from 'react';

interface LogoProps {
  width?: number;
  height?: number;
  className?: string;
  imageClassName?: string;
  fill?: boolean;
  priority?: boolean;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

export function Logo({ 
  width, 
  height, 
  className = '', 
  imageClassName = '',
  fill = false,
  priority = false,
  size
}: LogoProps) {
  const sizeMap = {
    sm: { width: 120, height: 46 },
    md: { width: 200, height: 77 },
    lg: { width: 293, height: 113 },
    xl: { width: 400, height: 154 },
  };

  const dimensions = size 
    ? sizeMap[size] 
    : { width: width || 293, height: height || 113 };

  if (fill) {
    return (
      <div className={`relative ${className}`} style={{ width: '100%', height: '100%' }}>
        <Image
          src="/imagenes/banner_contabflow_transparente.png"
          alt="ContabFlow - Automatiza tu contabilidad"
          fill
          className={`object-contain ${imageClassName}`}
          priority={priority}
          sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
        />
      </div>
    );
  }

  return (
    <div className={`relative ${className}`}>
      <Image
        src="/imagenes/banner_contabflow_transparente.png"
        alt="ContabFlow - Automatiza tu contabilidad"
        width={dimensions.width}
        height={dimensions.height}
        className={`object-contain ${imageClassName}`}
        priority={priority}
      />
    </div>
  );
}

export function LogoWithText({ 
  width = 293, 
  height = 113, 
  className = '',
  priority = false 
}: LogoProps) {
  return (
    <div className={`relative ${className}`}>
      <Image
        src="/imagenes/banner_contabflow_transparente.png"
        alt="ContabFlow - Automatiza tu contabilidad"
        width={width}
        height={height}
        className="object-contain"
        priority={priority}
      />
    </div>
  );
}

export function ResponsiveLogo({ className = '' }: { className?: string }) {
  return (
    <div className={`relative w-full max-w-[293px] h-auto aspect-[293/113] ${className}`}>
      <Image
        src="/imagenes/banner_contabflow_transparente.png"
        alt="ContabFlow - Automatiza tu contabilidad"
        fill
        className="object-contain"
        priority
        sizes="(max-width: 640px) 200px, (max-width: 768px) 250px, 293px"
      />
    </div>
  );
}

export function LogoIcon({ size = 40 }: { size?: number }) {
  return (
    <div className="relative">
      <Image
        src="/imagenes/banner_contabflow_transparente.png"
        alt="ContabFlow"
        width={size}
        height={size * 0.386}
        className="object-contain"
      />
    </div>
  );
}
