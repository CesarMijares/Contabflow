'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { ArrowLeft, FileSearch } from 'lucide-react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context';
import { AsientoDetalle, type JournalEntry } from '../asiento-detalle';

export default function LibroDiarioDetallePage() {
  const params = useParams<{ id: string }>();
  const entryId = typeof params?.id === 'string' ? params.id : '';
  const { userProfile, user } = useAuth();

  const [asiento, setAsiento] = useState<JournalEntry | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadEntry = async () => {
      if (!user || !userProfile?.activeCompanyId || !entryId) {
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        const token = await user.getIdToken();
        const response = await fetch(
          `/api/accounting/entries/${encodeURIComponent(entryId)}?companyId=${encodeURIComponent(userProfile.activeCompanyId)}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );
        const result = await response.json().catch(() => null);

        if (response.status === 404) {
          setAsiento(null);
          return;
        }
        if (!response.ok) {
          throw new Error(result?.error || 'No se pudo cargar el asiento.');
        }

        setAsiento((result?.entry ?? null) as JournalEntry | null);
      } finally {
        setLoading(false);
      }
    };

    void loadEntry();
  }, [entryId, user, userProfile?.activeCompanyId]);

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">Detalle del asiento</h1>
            <p className="text-sm text-muted-foreground">
              Revisión completa del asiento contable seleccionado.
            </p>
          </div>
        </div>
        <Button asChild variant="outline">
          <Link href="/libro-diario">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Volver al libro diario
          </Link>
        </Button>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-5xl">
          {loading ? (
            <Card>
              <CardContent className="space-y-4 p-6">
                <Skeleton className="h-8 w-48" />
                <Skeleton className="h-5 w-64" />
                <Skeleton className="h-64 w-full" />
              </CardContent>
            </Card>
          ) : asiento ? (
            <Card>
              <CardContent className="p-0">
                <AsientoDetalle asiento={asiento} />
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardContent className="flex flex-col items-center justify-center gap-3 p-10 text-center">
                <FileSearch className="h-10 w-10 text-muted-foreground" />
                <div>
                  <p className="text-lg font-semibold text-foreground">Asiento no encontrado</p>
                  <p className="text-sm text-muted-foreground">
                    El identificador solicitado no existe o no pertenece a la empresa activa.
                  </p>
                </div>
                <Button asChild variant="outline">
                  <Link href="/asientos">Volver a Asientos</Link>
                </Button>
              </CardContent>
            </Card>
          )}
        </div>
      </main>
    </div>
  );
}
