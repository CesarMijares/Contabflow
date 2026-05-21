'use client';

import Image from 'next/image';
import { useEffect, useState } from 'react';
import { FileImage } from 'lucide-react';

type InvoiceImagePreviewProps = {
  companyId?: string | null;
  pathname?: string | null;
  alt: string;
  getToken: () => Promise<string>;
  className?: string;
  placeholderClassName?: string;
};

export function InvoiceImagePreview({
  companyId,
  pathname,
  alt,
  getToken,
  className = 'h-14 w-14',
  placeholderClassName = 'h-14 w-14',
}: InvoiceImagePreviewProps) {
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

        if (!response.ok) throw new Error('No se pudo cargar la imagen');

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
      <div className={`flex shrink-0 items-center justify-center rounded-md border border-dashed bg-muted text-muted-foreground ${placeholderClassName}`}>
        <FileImage className="h-5 w-5" />
      </div>
    );
  }

  return (
    <a href={src} target="_blank" rel="noreferrer" title="Ver imagen de la factura">
      <Image
        src={src}
        alt={alt}
        width={80}
        height={80}
        unoptimized
        className={`shrink-0 rounded-md border object-cover shadow-sm ${className}`}
      />
    </a>
  );
}
