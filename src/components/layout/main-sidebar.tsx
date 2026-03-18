'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  CreditCard, Users, ShoppingCart, ClipboardList, Wallet,
  Building, Home, ArrowRightLeft, Settings, BarChart3,
  BookCopy, BookOpen, Book, ClipboardPlus, Scale, AreaChart,
  CalendarDays, ReceiptText, Shield, Printer, Package,
  FlaskConical, History, FileMinus,
} from 'lucide-react';
import {
  Sidebar, SidebarContent, SidebarHeader, SidebarMenu,
  SidebarMenuItem, SidebarMenuButton, SidebarFooter,
  SidebarGroup, SidebarGroupLabel,
} from '@/components/ui/sidebar';
import { Logo } from '../icons/logo';
import { useAuth } from '@/contexts/auth-context';
import { doc } from 'firebase/firestore';
import { useDoc, useFirebase, useMemoFirebase } from '@/firebase';
import { Skeleton } from '../ui/skeleton';

const principalMenu    = [{ href: '/dashboard', label: 'Resumen', icon: Home }];
const contabilidadMenu = [
  { href: '/plan-de-cuentas',      label: 'Plan de Cuentas',         icon: BookCopy },
  { href: '/libro-diario',         label: 'Libro Diario',            icon: BookOpen },
  { href: '/libro-mayor',          label: 'Libro Mayor',             icon: Book },
  { href: '/asientos',             label: 'Asientos',                icon: ClipboardPlus },
  { href: '/balance-comprobacion', label: 'Balance de Comprobación', icon: Scale },
  { href: '/estados-financieros',  label: 'Estados Financieros',     icon: AreaChart },
  { href: '/notas-credito',        label: 'Notas de Crédito',        icon: FileMinus },
  { href: '/periodos',             label: 'Periodos',                icon: CalendarDays },
];
const operacionesMenu = [
  { href: '/clientes',           label: 'Clientes',              icon: Users },
  { href: '/proveedores',        label: 'Proveedores',           icon: ShoppingCart },
  { href: '/inventario',         label: 'Inventario',            icon: Package },
  { href: '/produccion',         label: 'Producción',            icon: FlaskConical },
  { href: '/facturacion',        label: 'Fact. Electrónica',     icon: ClipboardList },
  { href: '/facturacion-fisica', label: 'Fact. Física',          icon: Printer },
  { href: '/tesoreria',          label: 'Tesorería',             icon: Wallet },
  { href: '/conciliacion',       label: 'Conciliación Bancaria', icon: ArrowRightLeft },
];
const reportesMenu      = [{ href: '/reports', label: 'Reportes', icon: BarChart3 }];
const configuracionMenu = [
  { href: '/empresas',             label: 'Empresas',              icon: Building },
  { href: '/usuarios-roles',       label: 'Usuarios y Roles',      icon: Users },
  { href: '/configuracion-fiscal', label: 'Configuración Fiscal',  icon: ReceiptText },
  { href: '/seguridad',            label: 'Seguridad',             icon: Shield },
  { href: '/auditoria',            label: 'Auditoría',             icon: History },
  { href: '/settings',             label: 'Configuración General', icon: Settings },
  { href: '/pricing',              label: 'Planes',                icon: CreditCard },
];

type Company = { id: string; name: string; plan: string };

const getPlanColor = (plan: string) => {
  switch (plan?.toLowerCase()) {
    case 'pro': case 'profesional': return 'bg-gradient-to-r from-purple-500 to-pink-500';
    case 'basic': case 'básico':    return 'bg-gradient-to-r from-blue-500 to-blue-600';
    default:                        return 'bg-gradient-to-r from-gray-400 to-gray-500';
  }
};

const itemClass = (active: boolean) =>
  `mx-2 rounded-lg transition-all ${active
    ? 'bg-gradient-to-r from-blue-50 to-blue-100 text-blue-700 font-semibold shadow-sm'
    : 'text-gray-700 hover:bg-gray-50'}`;

function MenuGroup({ label, items, pathname }: {
  label: string;
  items: { href: string; label: string; icon: any }[];
  pathname: string;
}) {
  return (
    <SidebarGroup>
      <SidebarGroupLabel className="text-xs font-semibold text-gray-500 uppercase tracking-wider px-4 py-2">
        {label}
      </SidebarGroupLabel>
      <SidebarMenu>
        {items.map((item) => {
          const active = label === 'Principal'
            ? pathname === item.href
            : pathname.startsWith(item.href);
          return (
            <SidebarMenuItem key={item.href}>
              <SidebarMenuButton
                asChild
                isActive={active}
                className={itemClass(active)}
                tooltip={{ children: item.label, className: 'bg-gray-900 text-white' }}
              >
                <Link href={item.href}>
                  <item.icon className="h-5 w-5 shrink-0" />
                  <span>{item.label}</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          );
        })}
      </SidebarMenu>
    </SidebarGroup>
  );
}

export function MainSidebar() {
  const pathname = usePathname();
  const { userProfile } = useAuth();
  const { firestore } = useFirebase();

  const companyDocRef = useMemoFirebase(() => {
    if (!firestore || !userProfile?.activeCompanyId) return null;
    return doc(firestore, 'companies', userProfile.activeCompanyId);
  }, [firestore, userProfile?.activeCompanyId]);

  const { data: company, isLoading: isCompanyLoading } = useDoc<Company>(companyDocRef);

  return (
    <Sidebar collapsible="offcanvas" className="border-r border-gray-200">

      <SidebarHeader className="border-b border-gray-100 bg-white">
        <div className="flex items-center gap-3 px-4 py-5">
          <Logo className="h-10 w-10 shrink-0 text-primary" />
          <div className="flex flex-col">
            <h1 className="font-headline text-xl font-bold leading-none">
              <span className="text-[#4CAF50]">Contab</span>
              <span className="text-primary">Flow</span>
            </h1>
            <p className="text-xs text-gray-500 font-medium mt-0.5">Contabilidad Automática</p>
          </div>
        </div>
        {!isCompanyLoading && company && (
          <div className="px-3 pb-3">
            <div className={`${getPlanColor(company.plan)} rounded-lg p-2.5`}>
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs text-white/80 font-medium">Plan Actual</p>
                  <p className="text-sm font-bold text-white capitalize">{company.plan}</p>
                </div>
                <CreditCard className="h-5 w-5 text-white/80" />
              </div>
            </div>
          </div>
        )}
      </SidebarHeader>

      <SidebarContent className="bg-white">
        <MenuGroup label="Principal"      items={principalMenu}    pathname={pathname} />
        <MenuGroup label="Contabilidad"   items={contabilidadMenu} pathname={pathname} />
        <MenuGroup label="Operaciones"    items={operacionesMenu}  pathname={pathname} />
        <MenuGroup label="Reportes"       items={reportesMenu}     pathname={pathname} />
        <MenuGroup label="Configuración"  items={configuracionMenu} pathname={pathname} />
      </SidebarContent>

      <SidebarFooter className="border-t border-gray-100 bg-white p-3">
        <SidebarMenu>
          <SidebarMenuItem>
            {isCompanyLoading ? (
              <div className="flex items-center gap-3 p-1">
                <Skeleton className="h-9 w-9 rounded-lg shrink-0" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-3.5 w-3/4" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              </div>
            ) : company ? (
              <div className="flex items-center gap-3 p-2 rounded-lg bg-gray-50">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-blue-500 to-blue-600">
                  <Building className="h-4 w-4 text-white" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-gray-900 truncate">{company.name}</p>
                  <p className="text-xs text-gray-500 capitalize">Plan {company.plan}</p>
                </div>
              </div>
            ) : null}
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>

    </Sidebar>
  );
}
