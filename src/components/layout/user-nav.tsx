'use client';

import Link from 'next/link';
import { ChevronDown, LogOut, Settings, User as UserIcon } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuth } from '@/contexts/auth-context';

export function UserNav() {
  const { user, userProfile, logout } = useAuth();

  if (!user?.email) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="relative h-10 justify-start gap-2 p-1 sm:p-0">
          <Avatar className="h-9 w-9">
            <AvatarImage
              src={user.photoURL || `https://avatar.vercel.sh/${user.email}.png`}
              referrerPolicy="no-referrer"
              alt={user.displayName || user.email}
            />
            <AvatarFallback>{user.displayName?.charAt(0) || user.email.charAt(0).toUpperCase()}</AvatarFallback>
          </Avatar>
          <div className="hidden flex-col items-start text-left lg:flex">
            <span className="text-sm font-medium">{user.displayName || user.email}</span>
            <span className="text-xs capitalize text-muted-foreground">{userProfile?.role || 'Usuario'}</span>
          </div>
          <ChevronDown className="ml-1 hidden h-4 w-4 text-muted-foreground lg:block" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-56" align="end" forceMount>
        <DropdownMenuLabel className="font-normal">
          <div className="flex flex-col space-y-1">
            <p className="text-sm font-medium leading-none">{user.displayName || 'Usuario'}</p>
            <p className="text-xs leading-none text-muted-foreground">{user.email}</p>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Mi Cuenta</DropdownMenuLabel>
          <DropdownMenuItem asChild>
            <Link href="/settings#perfil-usuario">
              <UserIcon />
              Perfil
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href="/settings">
              <Settings />
              Configuración
            </Link>
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={logout} className="text-destructive">
          <LogOut />
          Cerrar sesión
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
