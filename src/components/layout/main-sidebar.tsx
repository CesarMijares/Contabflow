'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  BookOpen,
  Briefcase,
  ChevronRight,
  Home,
  Landmark,
  Lock,
  Package,
  ReceiptText,
  Settings,
  ShoppingCart,
  Stamp,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useCompanyAccess } from '@/hooks/use-company-access';
import { useAuth } from '@/contexts/auth-context';
import { Skeleton } from '../ui/skeleton';
import { evaluateAccess, formatPlanName } from '@/lib/access-control';
import { NAV_GROUPS, findActive, type NavGroup, type NavGroupId, type NavItem } from '@/lib/navigation';

const ICONOS: Partial<Record<NavGroupId, LucideIcon>> = {
  ventas: ReceiptText,
  compras: ShoppingCart,
  inventario: Package,
  bancos: Landmark,
  nomina: Users,
  impuestos: Stamp,
  contabilidad: BookOpen,
  configuracion: Settings,
};

const getPlanColor = (plan?: string | null) => {
  switch (plan?.toLowerCase()) {
    case 'pro':
    case 'profesional':
      return 'from-purple-600 to-pink-600';
    case 'basic':
    case 'básico':
      return 'from-blue-600 to-blue-700';
    default:
      return 'from-gray-600 to-gray-700';
  }
};

const FOCO = 'focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-600';

type Acceso = { allowed: boolean; reason?: string | null };

function Opcion({ item, icon: Icon, activa, acceso, tourId }: { item: NavItem; icon?: LucideIcon; activa: boolean; acceso: Acceso; tourId?: string }) {
  const base = `group flex min-h-9 items-center gap-3 rounded-[5px] px-3 py-1.5 text-sm transition-colors ${FOCO}`;
  if (!acceso.allowed) {
    return (
      <div data-tour={tourId} title={acceso.reason || 'No disponible'} className={`${base} text-gray-500`}>
        {Icon && <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />}
        <span className="flex-1">{item.label}</span>
        <Lock className="h-4 w-4 shrink-0" aria-label="No disponible" />
      </div>
    );
  }
  return (
    <Link
      href={item.href}
      data-tour={tourId}
      aria-current={activa ? 'page' : undefined}
      className={`${base} ${activa ? 'bg-gradient-to-r from-blue-50 to-blue-100 font-semibold text-blue-700' : 'text-gray-700 hover:bg-gray-100'}`}
    >
      {Icon && <Icon className="h-5 w-5 shrink-0 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden="true" />}
      <span>{item.label}</span>
    </Link>
  );
}

export function MainSidebar({}: { onClose?: () => void }) {
  const pathname = usePathname();
  const { company, plan, role, subscriptionStatus, companyStatus, planExpiresAt, moduleOverrides, isLoading } = useCompanyAccess();
  const { userProfile } = useAuth();
  // Vista para estudios contables (ítem 52): solo con acceso a 2 o más empresas.
  const esEstudio = (userProfile?.companyIds?.length ?? 0) >= 2;

  const activa = findActive(pathname);
  const [abierto, setAbierto] = useState<NavGroupId | null>(activa?.group ?? null);
  // Al cambiar de pantalla (también desde el buscador) se abre el grupo donde está.
  useEffect(() => setAbierto(activa?.group ?? null), [activa?.group, pathname]);

  const acceso = (href: string): Acceso => evaluateAccess(href, { role, plan, subscriptionStatus, companyStatus, planExpiresAt, moduleOverrides });

  const grupo = (g: NavGroup) => {
    const Icon = ICONOS[g.id];
    if (g.items.length === 1) {
      return <Opcion key={g.id} item={g.items[0]} icon={Icon} activa={activa?.href === g.items[0].href} acceso={acceso(g.items[0].href)} />;
    }
    const estaAbierto = abierto === g.id;
    return (
      <div key={g.id}>
        <button
          type="button"
          aria-expanded={estaAbierto}
          aria-controls={`menu-${g.id}`}
          data-tour={`sidebar-${g.id}`}
          onClick={() => setAbierto(estaAbierto ? null : g.id)}
          className={`group flex min-h-10 w-full items-center gap-3 rounded-[5px] px-3 text-left text-sm font-semibold transition-colors hover:bg-gray-100 ${FOCO} ${activa?.group === g.id ? 'text-blue-700' : 'text-gray-800'}`}
        >
          {Icon && <Icon className="h-5 w-5 shrink-0 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden="true" />}
          <span className="flex-1">{g.label}</span>
          <ChevronRight className={`h-4 w-4 shrink-0 text-gray-500 transition-transform motion-reduce:transition-none ${estaAbierto ? 'rotate-90' : ''}`} aria-hidden="true" />
        </button>
        {estaAbierto && (
          <div id={`menu-${g.id}`} className="mb-1.5 ml-[21px] border-l border-gray-200 pl-2.5 duration-200 animate-in fade-in slide-in-from-top-1 motion-reduce:animate-none">
            {g.items.map((item) => (
              <Opcion key={item.href} item={item} activa={activa?.href === item.href} acceso={acceso(item.href)} />
            ))}
          </div>
        )}
      </div>
    );
  };

  const [inicio, ...resto] = NAV_GROUPS.filter((g) => g.id !== 'ayuda');
  const configuracion = resto.find((g) => g.id === 'configuracion')!;
  const tarjeta = `mx-3 my-3 block rounded-lg bg-gradient-to-r p-3 text-white ${getPlanColor(plan)}`;
  const datosEmpresa = (
    <>
      <span className="block truncate text-sm font-bold">{company?.name}</span>
      <span className="block text-xs font-medium">
        Plan <span className="capitalize">{formatPlanName((plan as any) || 'trial')}</span>
        {acceso('/empresas').allowed && ' · Cambiar empresa'}
      </span>
    </>
  );

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <Link href="/dashboard" aria-label="ContabFlow, ir al resumen" className={`shrink-0 px-4 pt-5 ${FOCO}`}>
        <Image src="/imagenes/contabflow-logo-grande.webp" alt="ContabFlow" width={900} height={143} priority className="h-auto w-[210px]" />
      </Link>

      {isLoading ? (
        <Skeleton className="mx-3 my-3 h-[60px] shrink-0 rounded-lg" />
      ) : company ? (
        acceso('/empresas').allowed ? (
          <Link href="/empresas" className={`${tarjeta} shrink-0 transition hover:brightness-110 ${FOCO}`}>
            {datosEmpresa}
          </Link>
        ) : (
          <div className={`${tarjeta} shrink-0`}>{datosEmpresa}</div>
        )
      ) : (
        <div className="h-3 shrink-0" />
      )}

      <nav aria-label="Menú principal" className="flex min-h-0 flex-1 flex-col">
        <div className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-2">
          {inicio.items
            .filter((item) => item.href !== '/estudio' || esEstudio)
            .map((item) => (
              <Opcion
                key={item.href}
                item={item}
                icon={item.href === '/estudio' ? Briefcase : Home}
                activa={activa?.href === item.href}
                acceso={acceso(item.href)}
                tourId={item.href === '/dashboard' ? 'sidebar-dashboard' : undefined}
              />
            ))}
          {resto.filter((g) => g.id !== 'configuracion').map(grupo)}
        </div>
        <div className="max-h-[50%] shrink-0 overflow-y-auto border-t border-gray-200 px-2 py-2">{grupo(configuracion)}</div>
      </nav>
    </div>
  );
}
