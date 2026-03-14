'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  CreditCard,
  Users,
  ShoppingCart,
  ClipboardList,
  Wallet,
  Building,
  Home,
  ArrowRightLeft,
  Settings,
  BarChart3,
  BookCopy,
  BookOpen,
  Book,
  ClipboardPlus,
  Scale,
  AreaChart,
  CalendarDays,
  ReceiptText,
  Shield,
  Printer,
  Package,
  FlaskConical,
  History,
  FileMinus,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';

import {
  Sidebar,
  SidebarHeader,
  SidebarContent,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  useSidebar,
} from '@/components/ui/sidebar';

import { Logo } from '../icons/logo';
import { useAuth } from '@/contexts/auth-context';
import { doc } from 'firebase/firestore';
import { useDoc, useFirebase, useMemoFirebase } from '@/firebase';
import { Skeleton } from '../ui/skeleton';
import { Button } from '../ui/button';

const principalMenu = [{ href: '/dashboard', label: 'Resumen', icon: Home }];

const contabilidadMenu = [
  { href: '/plan-de-cuentas', label: 'Plan de Cuentas', icon: BookCopy },
  { href: '/libro-diario', label: 'Libro Diario', icon: BookOpen },
  { href: '/libro-mayor', label: 'Libro Mayor', icon: Book },
  { href: '/asientos', label: 'Asientos', icon: ClipboardPlus },
  { href: '/balance-comprobacion', label: 'Balance de Comprobación', icon: Scale },
  { href: '/estados-financieros', label: 'Estados Financieros', icon: AreaChart },
  { href: '/notas-credito', label: 'Notas de Crédito', icon: FileMinus },
  { href: '/periodos', label: 'Periodos', icon: CalendarDays },
];

const operacionesMenu = [
  { href: '/clientes', label: 'Clientes', icon: Users },
  { href: '/proveedores', label: 'Proveedores', icon: ShoppingCart },
  { href: '/inventario', label: 'Inventario', icon: Package },
  { href: '/produccion', label: 'Producción', icon: FlaskConical },
  { href: '/facturacion', label: 'Fact. Electrónica', icon: ClipboardList },
  { href: '/facturacion-fisica', label: 'Fact. Física', icon: Printer },
  { href: '/tesoreria', label: 'Tesorería', icon: Wallet },
  { href: '/conciliacion', label: 'Conciliación Bancaria', icon: ArrowRightLeft },
];

const reportesMenu = [
  { href: '/reports', label: 'Reportes', icon: BarChart3 },
];

const configuracionMenu = [
  { href: '/empresas', label: 'Empresas', icon: Building },
  { href: '/usuarios-roles', label: 'Usuarios y Roles', icon: Users },
  { href: '/configuracion-fiscal', label: 'Configuración Fiscal', icon: ReceiptText },
  { href: '/seguridad', label: 'Seguridad', icon: Shield },
  { href: '/auditoria', label: 'Auditoría', icon: History },
  { href: '/settings', label: 'Configuración General', icon: Settings },
  { href: '/pricing', label: 'Planes', icon: CreditCard },
];

type Company = {
  id: string;
  name: string;
  plan: string;
};

export function MainSidebar() {
  const pathname = usePathname();
  const { userProfile } = useAuth();
  const { firestore } = useFirebase();
  const { state, toggleSidebar } = useSidebar();

  const isCollapsed = state === 'collapsed';

  const companyDocRef = useMemoFirebase(() => {
    if (!firestore || !userProfile?.activeCompanyId) return null;
    return doc(firestore, 'companies', userProfile.activeCompanyId);
  }, [firestore, userProfile?.activeCompanyId]);

  const { data: company, isLoading: isCompanyLoading } = useDoc<Company>(companyDocRef);

  const getPlanColor = (plan: string) => {
    switch (plan?.toLowerCase()) {
      case 'pro':
      case 'profesional':
        return 'bg-gradient-to-r from-purple-500 to-pink-500';
      case 'basic':
      case 'básico':
        return 'bg-gradient-to-r from-blue-500 to-blue-600';
      default:
        return 'bg-gradient-to-r from-gray-400 to-gray-500';
    }
  };

  return (
    <Sidebar collapsible="icon" className="border-r border-gray-200 bg-white">

      {/* HEADER */}
      <SidebarHeader className="border-b border-gray-100">
        <div className="flex items-center justify-between py-4 px-4">

          <div className="flex items-center gap-3 group-data-[collapsible=icon]:justify-center">
            <Logo className="h-10 w-10 text-primary transition-all group-data-[collapsible=icon]:h-8 group-data-[collapsible=icon]:w-8" />

            <div className="flex flex-col group-data-[collapsible=icon]:hidden">
              <h1 className="font-headline text-xl font-bold">
                <span className="text-[#4CAF50]">Contab</span>
                <span className="text-primary">Flow</span>
              </h1>
              <p className="text-xs text-gray-500 font-medium">
                Contabilidad Automática
              </p>
            </div>
          </div>

          {/* BOTON TOGGLE */}
          <Button
            variant="ghost"
            size="icon"
            onClick={toggleSidebar}
            className="h-8 w-8 rounded-md hover:bg-gray-100 transition-all"
          >
            {isCollapsed ? (
              <ChevronRight className="h-5 w-5 text-gray-600" />
            ) : (
              <ChevronLeft className="h-5 w-5 text-gray-600" />
            )}
          </Button>

        </div>

        {/* PLAN BADGE */}
        {!isCompanyLoading && company && (
          <div className="px-4 pb-4 group-data-[collapsible=icon]:hidden">
            <div className={`${getPlanColor(company.plan)} rounded-lg p-3 shadow-md`}>
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs text-white/80">Plan Actual</p>
                  <p className="text-lg font-bold text-white capitalize">
                    {company.plan}
                  </p>
                </div>
                <CreditCard className="h-6 w-6 text-white/80" />
              </div>
            </div>
          </div>
        )}
      </SidebarHeader>

      {/* CONTENT */}
      <SidebarContent>

        {/* PRINCIPAL */}
        <SidebarGroup>
          <SidebarGroupLabel>Principal</SidebarGroupLabel>
          <SidebarMenu>
            {principalMenu.map((item) => (
              <SidebarMenuItem key={item.href}>
                <Link href={item.href}>
                  <SidebarMenuButton isActive={pathname === item.href}>
                    <item.icon className="h-5 w-5" />
                    <span className="group-data-[collapsible=icon]:hidden">
                      {item.label}
                    </span>
                  </SidebarMenuButton>
                </Link>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>

        {/* CONTABILIDAD */}
        <SidebarGroup>
          <SidebarGroupLabel>Contabilidad</SidebarGroupLabel>
          <SidebarMenu>
            {contabilidadMenu.map((item) => (
              <SidebarMenuItem key={item.href}>
                <Link href={item.href}>
                  <SidebarMenuButton isActive={pathname.startsWith(item.href)}>
                    <item.icon className="h-5 w-5" />
                    <span className="group-data-[collapsible=icon]:hidden">
                      {item.label}
                    </span>
                  </SidebarMenuButton>
                </Link>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>

        {/* OPERACIONES */}
        <SidebarGroup>
          <SidebarGroupLabel>Operaciones</SidebarGroupLabel>
          <SidebarMenu>
            {operacionesMenu.map((item) => (
              <SidebarMenuItem key={item.href}>
                <Link href={item.href}>
                  <SidebarMenuButton isActive={pathname.startsWith(item.href)}>
                    <item.icon className="h-5 w-5" />
                    <span className="group-data-[collapsible=icon]:hidden">
                      {item.label}
                    </span>
                  </SidebarMenuButton>
                </Link>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>

        {/* REPORTES */}
        <SidebarGroup>
          <SidebarGroupLabel>Reportes</SidebarGroupLabel>
          <SidebarMenu>
            {reportesMenu.map((item) => (
              <SidebarMenuItem key={item.href}>
                <Link href={item.href}>
                  <SidebarMenuButton isActive={pathname.startsWith(item.href)}>
                    <item.icon className="h-5 w-5" />
                    <span className="group-data-[collapsible=icon]:hidden">
                      {item.label}
                    </span>
                  </SidebarMenuButton>
                </Link>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>

        {/* CONFIGURACION */}
        <SidebarGroup>
          <SidebarGroupLabel>Configuración</SidebarGroupLabel>
          <SidebarMenu>
            {configuracionMenu.map((item) => (
              <SidebarMenuItem key={item.href}>
                <Link href={item.href}>
                  <SidebarMenuButton isActive={pathname.startsWith(item.href)}>
                    <item.icon className="h-5 w-5" />
                    <span className="group-data-[collapsible=icon]:hidden">
                      {item.label}
                    </span>
                  </SidebarMenuButton>
                </Link>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>

      </SidebarContent>

      {/* FOOTER */}
      <SidebarFooter className="border-t border-gray-100 p-4">
        {isCompanyLoading ? (
          <Skeleton className="h-10 w-full rounded-lg" />
        ) : company ? (
          <div className="flex items-center gap-3 p-2 rounded-lg bg-gray-50">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-500">
              <Building className="h-5 w-5 text-white" />
            </div>

            <div className="group-data-[collapsible=icon]:hidden">
              <p className="text-sm font-semibold text-gray-900 truncate">
                {company.name}
              </p>
              <p className="text-xs text-gray-500">
                Plan {company.plan}
              </p>
            </div>
          </div>
        ) : null}
      </SidebarFooter>

    </Sidebar>
  );
}