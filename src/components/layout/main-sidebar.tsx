'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  CreditCard,
  Users,
  ShoppingCart,
  ClipboardList,
  Wallet,
  FileText,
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

import Link from 'next/link'

import {
  Sidebar,
  SidebarContent,
  SidebarHeader,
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
    <Sidebar collapsible="icon" className="border-r border-gray-200" variant="inset">
      {/* Header con Logo y Botón Toggle */}
      <SidebarHeader className="border-b border-gray-100 bg-white">
        <div className="flex items-center justify-between py-6 px-4">
          <div className="flex items-center gap-3 group-data-[collapsible=icon]:justify-center">
            <div className="relative">
              <Logo className="h-12 w-12 text-primary transition-all group-data-[collapsible=icon]:h-8 group-data-[collapsible=icon]:w-8" />
            </div>
            <div className="flex flex-col group-data-[collapsible=icon]:hidden">
              <h1 className="font-headline text-2xl font-bold">
                <span className="text-[#4CAF50]">Contab</span>
                <span className="text-primary">Flow</span>
              </h1>
              <p className="text-xs text-gray-500 font-medium">Contabilidad Automática</p>
            </div>
          </div>
          
          {/* Botón Toggle para Desktop */}
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 rounded-full hover:bg-gray-100 transition-colors"
            onClick={toggleSidebar}
          >
            {isCollapsed ? (
              <ChevronRight className="h-5 w-5 text-gray-600" />
            ) : (
              <ChevronLeft className="h-5 w-5 text-gray-600" />
            )}
          </Button>
        </div>

        {/* Badge del Plan Actual */}
        {!isCompanyLoading && company && (
          <div className="px-4 pb-4 group-data-[collapsible=icon]:hidden">
            <div className={`${getPlanColor(company.plan)} rounded-lg p-3 shadow-md`}>
              <div className="flex items-center justify-between">
                <div className="flex-1">
                  <p className="text-xs text-white/80 font-medium">Plan Actual</p>
                  <p className="text-lg font-bold text-white capitalize">{company.plan}</p>
                </div>
                <CreditCard className="h-6 w-6 text-white/80" />
              </div>
            </div>
          </div>
        )}
      </SidebarHeader>

      <SidebarContent className="bg-white">
        {/* Principal */}
        <SidebarGroup>
          <SidebarGroupLabel className="text-xs font-semibold text-gray-500 uppercase tracking-wider px-4 py-2">
            Principal
          </SidebarGroupLabel>
          <SidebarMenu>
            {principalMenu.map((item) => (
              <SidebarMenuItem key={item.href}>
                <Link href={item.href} passHref>
                  <SidebarMenuButton
                    asChild
                    isActive={pathname === item.href}
                    className={`
                      mx-2 rounded-lg transition-all
                      ${pathname === item.href
                        ? 'bg-gradient-to-r from-blue-50 to-blue-100 text-blue-700 font-semibold shadow-sm'
                        : 'text-gray-700 hover:bg-gray-50'
                      }
                    `}
                    tooltip={{
                      children: item.label,
                      className: 'bg-gray-900 text-white',
                    }}
                  >
                    <span className="flex items-center gap-3 py-2.5">
                      <item.icon className="h-5 w-5" />
                      <span>{item.label}</span>
                    </span>
                  </SidebarMenuButton>
                </Link>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>

        {/* Contabilidad */}
        <SidebarGroup>
          <SidebarGroupLabel className="text-xs font-semibold text-gray-500 uppercase tracking-wider px-4 py-2">
            Contabilidad
          </SidebarGroupLabel>
          <SidebarMenu>
            {contabilidadMenu.map((item) => (
              <SidebarMenuItem key={item.href}>
                <Link href={item.href} passHref>
                  <SidebarMenuButton
                    asChild
                    isActive={pathname.startsWith(item.href)}
                    className={`
                      mx-2 rounded-lg transition-all
                      ${pathname.startsWith(item.href)
                        ? 'bg-gradient-to-r from-blue-50 to-blue-100 text-blue-700 font-semibold shadow-sm'
                        : 'text-gray-700 hover:bg-gray-50'
                      }
                    `}
                    tooltip={{
                      children: item.label,
                      className: 'bg-gray-900 text-white',
                    }}
                  >
                    <span className="flex items-center gap-3 py-2.5">
                      <item.icon className="h-5 w-5" />
                      <span>{item.label}</span>
                    </span>
                  </SidebarMenuButton>
                </Link>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>

        {/* Operaciones */}
        <SidebarGroup>
          <SidebarGroupLabel className="text-xs font-semibold text-gray-500 uppercase tracking-wider px-4 py-2">
            Operaciones
          </SidebarGroupLabel>
          <SidebarMenu>
            {operacionesMenu.map((item) => (
              <SidebarMenuItem key={item.href}>
                <Link href={item.href} passHref>
                  <SidebarMenuButton
                    asChild
                    isActive={pathname.startsWith(item.href)}
                    className={`
                      mx-2 rounded-lg transition-all
                      ${pathname.startsWith(item.href)
                        ? 'bg-gradient-to-r from-blue-50 to-blue-100 text-blue-700 font-semibold shadow-sm'
                        : 'text-gray-700 hover:bg-gray-50'
                      }
                    `}
                    tooltip={{
                      children: item.label,
                      className: 'bg-gray-900 text-white',
                    }}
                  >
                    <span className="flex items-center gap-3 py-2.5">
                      <item.icon className="h-5 w-5" />
                      <span>{item.label}</span>
                    </span>
                  </SidebarMenuButton>
                </Link>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>

        {/* Reportes */}
        <SidebarGroup>
          <SidebarGroupLabel className="text-xs font-semibold text-gray-500 uppercase tracking-wider px-4 py-2">
            Reportes
          </SidebarGroupLabel>
          <SidebarMenu>
            {reportesMenu.map((item) => (
              <SidebarMenuItem key={item.href}>
                <Link href={item.href} passHref>
                  <SidebarMenuButton
                    asChild
                    isActive={pathname.startsWith(item.href)}
                    className={`
                      mx-2 rounded-lg transition-all
                      ${pathname.startsWith(item.href)
                        ? 'bg-gradient-to-r from-blue-50 to-blue-100 text-blue-700 font-semibold shadow-sm'
                        : 'text-gray-700 hover:bg-gray-50'
                      }
                    `}
                    tooltip={{
                      children: item.label,
                      className: 'bg-gray-900 text-white',
                    }}
                  >
                    <span className="flex items-center gap-3 py-2.5">
                      <item.icon className="h-5 w-5" />
                      <span>{item.label}</span>
                    </span>
                  </SidebarMenuButton>
                </Link>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>

        {/* Configuración */}
        <SidebarGroup>
          <SidebarGroupLabel className="text-xs font-semibold text-gray-500 uppercase tracking-wider px-4 py-2">
            Configuración
          </SidebarGroupLabel>
          <SidebarMenu>
            {configuracionMenu.map((item) => (
              <SidebarMenuItem key={item.href}>
                <Link href={item.href} passHref>
                  <SidebarMenuButton
                    asChild
                    isActive={pathname.startsWith(item.href)}
                    className={`
                      mx-2 rounded-lg transition-all
                      ${pathname.startsWith(item.href)
                        ? 'bg-gradient-to-r from-blue-50 to-blue-100 text-blue-700 font-semibold shadow-sm'
                        : 'text-gray-700 hover:bg-gray-50'
                      }
                    `}
                    tooltip={{
                      children: item.label,
                      className: 'bg-gray-900 text-white',
                    }}
                  >
                    <span className="flex items-center gap-3 py-2.5">
                      <item.icon className="h-5 w-5" />
                      <span>{item.label}</span>
                    </span>
                  </SidebarMenuButton>
                </Link>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>

      {/* Footer con Empresa Activa */}
      <SidebarFooter className="border-t border-gray-100 bg-white p-4">
        <SidebarMenu>
          <SidebarMenuItem>
            {isCompanyLoading ? (
              <div className="flex items-center gap-3">
                <Skeleton className="h-10 w-10 rounded-lg" />
                <div className="flex-1 space-y-2 group-data-[collapsible=icon]:hidden">
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              </div>
            ) : company ? (
              <div className="flex items-center gap-3 p-2 rounded-lg bg-gray-50">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-gradient-to-br from-blue-500 to-blue-600">
                  <Building className="h-5 w-5 text-white" />
                </div>
                <div className="flex-1 group-data-[collapsible=icon]:hidden">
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

} from '@/components/ui/sidebar'

import {
  LayoutDashboard,
  Building2,
  CreditCard,
  Scale,
  FileText,
  Users,
  Settings,
} from 'lucide-react'

export function MainSidebar() {
  return (
    <Sidebar collapsible="icon">

      <SidebarHeader>
        <div className="flex items-center gap-2 px-2 py-2 text-lg font-semibold">
          Contabflow
        </div>
      </SidebarHeader>

      <SidebarContent>

        <SidebarMenu>

          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip="Dashboard">
              <Link href="/dashboard">
                <LayoutDashboard />
                <span>Dashboard</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>

          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip="Empresas">
              <Link href="/empresas">
                <Building2 />
                <span>Empresas</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>

          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip="Bancos">
              <Link href="/bancos">
                <CreditCard />
                <span>Bancos</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>

          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip="Contabilidad">
              <Link href="/contabilidad">
                <Scale />
                <span>Contabilidad</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>

          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip="Facturación">
              <Link href="/facturacion">
                <FileText />
                <span>Facturación</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>

          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip="Usuarios">
              <Link href="/usuarios">
                <Users />
                <span>Usuarios</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>

          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip="Configuración">
              <Link href="/settings">
                <Settings />
                <span>Configuración</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>

        </SidebarMenu>

      </SidebarContent>

    </Sidebar>
  )

}