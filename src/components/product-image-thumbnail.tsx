'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { ImageIcon, Package } from 'lucide-react';
import { cn } from '@/lib/utils';

type ProductImageThumbnailProps = {
  companyId?: string | null;
  pathname?: string | null;
  alt: string;
  getToken: () => Promise<string>;
  className?: string;
  placeholderClassName?: string;
};

export function ProductImageThumbnail({
  companyId,
  pathname,
  alt,
  getToken,
  className,
  placeholderClassName,
}: ProductImageThumbnailProps) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;

    async function loadImage() {
      if (!companyId || !pathname) {
        setSrc(null);
        setFailed(false);
        return;
      }

      try {
        setFailed(false);
        const token = await getToken();
        const response = await fetch(
          `/api/blob/file?companyId=${encodeURIComponent(companyId)}&pathname=${encodeURIComponent(pathname)}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );

        if (!response.ok) {
          throw new Error('No se pudo cargar la imagen');
        }

        const blob = await response.blob();
        objectUrl = URL.createObjectURL(blob);
        if (!cancelled) setSrc(objectUrl);
      } catch {
        if (!cancelled) {
          setSrc(null);
          setFailed(true);
        }
      }
    }

    void loadImage();

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [companyId, getToken, pathname]);

  if (!src || failed) {
    return (
      <div
        className={cn(
          'flex h-12 w-12 items-center justify-center rounded-md border border-dashed bg-gray-50 text-gray-400',
          placeholderClassName
        )}
        title={failed ? 'No se pudo cargar la imagen' : 'Sin imagen'}
      >
        {failed ? <ImageIcon className="h-5 w-5" /> : <Package className="h-5 w-5" />}
      </div>
    );
  }

  return (
    <Image
      src={src}
      alt={alt}
      width={80}
      height={80}
      unoptimized
      className={cn('h-12 w-12 rounded-md border object-cover shadow-sm', className)}
    />
  );
}
