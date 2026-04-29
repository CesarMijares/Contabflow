'use client';

import { useState } from 'react';
import { EmailAuthProvider, reauthenticateWithCredential } from 'firebase/auth';
import { Lock } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';

interface LockScreenProps {
  onUnlock: () => void;
}

export function LockScreen({ onUnlock }: LockScreenProps) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isUnlocking, setIsUnlocking] = useState(false);

  const handleUnlock = async () => {
    if (!user?.email) {
      setError('No se pudo validar la sesión actual.');
      return;
    }

    if (!password.trim()) {
      setError('Ingresa tu contraseña para continuar.');
      return;
    }

    try {
      setIsUnlocking(true);
      const credential = EmailAuthProvider.credential(user.email, password);
      await reauthenticateWithCredential(user, credential);
      setError('');
      toast({
        title: 'Sesión desbloqueada',
        description: 'Bienvenido de nuevo.',
      });
      onUnlock();
    } catch {
      setError('Contraseña incorrecta. Inténtalo de nuevo.');
    } finally {
      setIsUnlocking(false);
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      void handleUnlock();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm">
      <Card className="w-full max-w-sm">
        <CardHeader className="text-center">
          {user && (
            <div className="flex flex-col items-center gap-4">
              <Avatar className="h-20 w-20">
                <AvatarImage
                  src={`https://avatar.vercel.sh/${user.email}.png`}
                  alt={user.displayName || ''}
                />
                <AvatarFallback>{user.displayName?.charAt(0) || 'U'}</AvatarFallback>
              </Avatar>
              <CardTitle className="font-headline text-2xl">
                {user.displayName || 'Usuario'}
              </CardTitle>
            </div>
          )}
          <CardDescription>
            Tu sesión está bloqueada por inactividad. Ingresa tu contraseña para continuar.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="password">Contraseña</Label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="********"
                className="pl-10"
                disabled={isUnlocking}
              />
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
          </div>
          <Button onClick={() => void handleUnlock()} className="w-full" disabled={isUnlocking}>
            {isUnlocking ? 'Validando...' : 'Desbloquear'}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
