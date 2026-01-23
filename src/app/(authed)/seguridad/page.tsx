'use client';

import { useState } from 'react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CardFooter,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Separator } from '@/components/ui/separator';
import {
  KeyRound,
  Smartphone,
  ShieldCheck,
  LogOut,
  Save,
  Laptop,
  Monitor,
  QrCode,
} from 'lucide-react';
import Image from 'next/image';
import { useToast } from '@/hooks/use-toast';

const initialSessions = [
  {
    id: 'session_1',
    device: 'Este dispositivo',
    type: 'Laptop',
    os: 'macOS Sonoma',
    browser: 'Chrome',
    location: 'Guayaquil, Ecuador',
    lastSeen: 'Ahora mismo',
    ip: '190.158.12.34',
    icon: Laptop,
  },
  {
    id: 'session_2',
    device: 'Oficina',
    type: 'Desktop',
    os: 'Windows 11',
    browser: 'Edge',
    location: 'Quito, Ecuador',
    lastSeen: 'Hace 2 horas',
    ip: '181.199.45.67',
    icon: Monitor,
  },
  {
    id: 'session_3',
    device: 'iPhone de John',
    type: 'Mobile',
    os: 'iOS 17.2',
    browser: 'Safari',
    location: 'Cuenca, Ecuador',
    lastSeen: 'Ayer',
    ip: '200.10.5.89',
    icon: Smartphone,
  },
];

type Session = typeof initialSessions[0];

export default function SeguridadPage() {
  const { toast } = useToast();
  const [is2faEnabled, setIs2faEnabled] = useState(false);
  const [is2faDialogOpen, setIs2faDialogOpen] = useState(false);
  const [activeSessions, setActiveSessions] = useState<Session[]>(initialSessions);
  const [selectedSession, setSelectedSession] = useState<Session | null>(null);

  const handleSessionDetailClick = (session: Session) => {
    setSelectedSession(session);
  };
  
  const handleEnable2fa = () => {
    // Here you would typically verify the code from the authenticator app
    setIs2faEnabled(true);
    setIs2faDialogOpen(false);
    toast({
      title: 'Éxito',
      description: 'La autenticación de dos factores ha sido habilitada.',
    });
  };

  const handleSignOutSession = (sessionId: string) => {
    setActiveSessions(sessions => sessions.filter(s => s.id !== sessionId));
    setSelectedSession(null);
    toast({
        title: 'Sesión cerrada',
        description: 'La sesión ha sido cerrada exitosamente.',
    });
  };

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Seguridad
            </h1>
            <p className="text-sm text-muted-foreground">
              Gestiona la seguridad de tu cuenta.
            </p>
          </div>
        </div>
      </header>
      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-2xl space-y-8">
          <Card className="rounded-[5px]">
            <CardHeader className="flex-row items-center gap-3 space-y-0">
              <KeyRound className="h-6 w-6" />
              <div>
                <CardTitle className="font-headline text-xl">
                  Cambiar Contraseña
                </CardTitle>
                <CardDescription>
                  Se recomienda usar una contraseña segura que no estés usando
                  en otro sitio.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="current-password">Contraseña Actual</Label>
                <Input id="current-password" type="password" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="new-password">Nueva Contraseña</Label>
                <Input id="new-password" type="password" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="confirm-password">
                  Confirmar Nueva Contraseña
                </Label>
                <Input id="confirm-password" type="password" />
              </div>
            </CardContent>
            <CardFooter className="border-t px-6 py-4">
              <Button className="ml-auto rounded-[3px]">
                <Save className="mr-2 h-4 w-4" />
                Actualizar Contraseña
              </Button>
            </CardFooter>
          </Card>

          <Card className="rounded-[5px]">
            <CardHeader className="flex-row items-center gap-3 space-y-0">
              <ShieldCheck className="h-6 w-6" />
              <div>
                <CardTitle className="font-headline text-xl">
                  Autenticación de Dos Factores (2FA)
                </CardTitle>
                <CardDescription>
                  Añade una capa extra de seguridad a tu cuenta.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <Dialog open={is2faDialogOpen} onOpenChange={setIs2faDialogOpen}>
                <div className="flex items-center justify-between rounded-lg border p-4">
                  <Label
                    htmlFor="2fa-switch"
                    className="flex flex-col gap-1 pr-4"
                  >
                    <span className="font-semibold">Habilitar 2FA</span>
                    <span className="font-normal leading-snug text-muted-foreground">
                      {is2faEnabled
                        ? 'La autenticación de dos factores está activa.'
                        : 'Se te pedirá un código de verificación al iniciar sesión.'}
                    </span>
                  </Label>
                  <Switch
                    id="2fa-switch"
                    checked={is2faEnabled}
                    onCheckedChange={(checked) => {
                      if (checked) {
                        setIs2faDialogOpen(true);
                      } else {
                        setIs2faEnabled(false);
                      }
                    }}
                  />
                </div>

                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Configurar Autenticación de Dos Factores</DialogTitle>
                    <DialogDescription>
                      Escanea este código QR con tu app de autenticación (ej. Google Authenticator)
                    </DialogDescription>
                  </DialogHeader>
                  <div className="flex flex-col items-center gap-4 py-4">
                    <div className="rounded-lg border bg-white p-2">
                      <Image
                        src="https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=otpauth://totp/Contabflow:john.doe@example.com?secret=JBSWY3DPEHPK3PXP&issuer=Contabflow"
                        alt="Código QR de ejemplo"
                        width={200}
                        height={200}
                      />
                    </div>
                    <div className="w-full space-y-2">
                        <Label htmlFor="verification-code">Código de Verificación</Label>
                        <Input id="verification-code" placeholder="Ingresa el código de 6 dígitos" />
                    </div>
                  </div>
                  <DialogFooter>
                    <Button onClick={handleEnable2fa}>
                      Habilitar
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </CardContent>
          </Card>

          <Card className="rounded-[5px]">
            <CardHeader className="flex-row items-center gap-3 space-y-0">
              <Laptop className="h-6 w-6" />
              <div>
                <CardTitle className="font-headline text-xl">
                  Sesiones Activas
                </CardTitle>
                <CardDescription>
                  Dispositivos que han iniciado sesión en tu cuenta.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <Dialog>
                {activeSessions.map((session, index) => (
                  <div key={session.id}>
                    <div className="flex items-center gap-4">
                      <session.icon className="h-8 w-8 text-muted-foreground" />
                      <div className="flex-grow">
                        <p className="font-semibold">
                          {session.device}{' '}
                          {session.id === 'session_1' && (
                            <span className="text-sm font-normal text-green-600">
                              (este dispositivo)
                            </span>
                          )}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {session.location} • {session.lastSeen}
                        </p>
                      </div>
                      <DialogTrigger asChild>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="hidden text-muted-foreground md:inline-flex"
                          onClick={() => handleSessionDetailClick(session)}
                        >
                          Ver detalle
                        </Button>
                      </DialogTrigger>
                    </div>
                    {index < activeSessions.length - 1 && (
                      <Separator className="my-4" />
                    )}
                  </div>
                ))}
                {selectedSession && (
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Detalle de la Sesión</DialogTitle>
                      <DialogDescription>
                        Información sobre el dispositivo y la conexión.
                      </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-2 py-4 text-sm">
                      <div className="flex justify-between rounded-lg bg-muted/50 p-3">
                        <span className="font-medium text-muted-foreground">Dispositivo</span>
                        <span className="font-bold text-primary">{selectedSession.device}</span>
                      </div>
                      <div className="flex justify-between rounded-lg bg-muted/50 p-3">
                        <span className="font-medium text-muted-foreground">Sistema Operativo</span>
                        <span className="font-bold text-foreground">{selectedSession.os}</span>
                      </div>
                      <div className="flex justify-between rounded-lg bg-muted/50 p-3">
                        <span className="font-medium text-muted-foreground">Navegador</span>
                        <span className="font-bold text-foreground">{selectedSession.browser}</span>
                      </div>
                      <div className="flex justify-between rounded-lg bg-muted/50 p-3">
                        <span className="font-medium text-muted-foreground">Ubicación</span>
                        <span className="font-bold text-foreground">{selectedSession.location}</span>
                      </div>
                      <div className="flex justify-between rounded-lg bg-muted/50 p-3">
                        <span className="font-medium text-muted-foreground">Dirección IP</span>
                        <span className="font-bold font-mono text-green-600">{selectedSession.ip}</span>
                      </div>
                      <div className="flex justify-between rounded-lg bg-muted/50 p-3">
                        <span className="font-medium text-muted-foreground">Última actividad</span>
                        <span className="font-bold text-foreground">{selectedSession.lastSeen}</span>
                      </div>
                    </div>
                    <DialogFooter>
                        {selectedSession.id !== 'session_1' && (
                            <Button variant="destructive" onClick={() => handleSignOutSession(selectedSession.id)}>Cerrar Sesión en este dispositivo</Button>
                        )}
                    </DialogFooter>
                  </DialogContent>
                )}
              </Dialog>
            </CardContent>
            <CardFooter className="border-t px-6 py-4">
              <Button variant="destructive" className="ml-auto rounded-[3px]">
                <LogOut className="mr-2 h-4 w-4" />
                Cerrar sesión en todos los demás dispositivos
              </Button>
            </CardFooter>
          </Card>
        </div>
      </main>
    </div>
  );
}
