'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  CreditCard,
  Users,
  ShoppingCart,
  ClipboardList,
  Wallet,
  Landmark,
  FileText,
  Building,
  ChevronLeft,
  ChevronRight,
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
} from 'lucide-react';

import {
  Sidebar,
  SidebarHeader,
  SidebarContent,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarFooter,
  useSidebar,
  SidebarGroup,
  SidebarGroupLabel,
} from '@/components/ui/sidebar';
import { Logo } from '../icons/logo';
import { Button } from '../ui/button';
import { useAuth } from '@/contexts/auth-context';
import { doc } from 'firebase/firestore';
import { useDoc, useFirebase, useMemoFirebase } from '@/firebase';
import { Skeleton } from '../ui/skeleton';

const principalMenu = [{ href: '/dashboard', label: 'Dashboard', icon: Home }];

const contabilidadMenu = [
  {
    href: '/plan-de-cuentas',
    label: 'Plan de Cuentas',
    icon: BookCopy,
  },
  {
    href: '/libro-diario', 
    label: 'Libro Diario', 
    icon: BookOpen 
   },
  { href: '/libro-mayor', 
    label: 'Libro Mayor',
    icon: Book
   },
  {
    href: '/asientos',
    label: 'Asientos', 
    icon: ClipboardPlus
   },
  {
    href: '/balance-comprobacion',
    label: 'Balance de Comprobación',
    icon: Scale,
  },
  {
    href: '/estados-financieros',
    label: 'Estados Financieros',
    icon: AreaChart,
  },
  {
    href: '/notas-credito',
    label: 'Notas de Crédito',
    icon: FileMinus,
  },
  {
     href: '/periodos',
     label: 'Periodos', 
     icon: CalendarDays  
   },
];

const operacionesMenu = [
  {
   href: '/clientes', 
   label: 'Clientes',
   icon: Users 
  },
  { 
   href: '/proveedores', 
   label: 'Proveedores',
   icon: ShoppingCart 
  },
  {
   href: '/inventario',                 label:'Inventario', 
icon: Package },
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
  {
    href: '/configuracion-fiscal',
    label: 'Configuración Fiscal',
    icon: ReceiptText,
  },
  { href: '/seguridad', label: 'Seguridad', icon: Shield },
  { href: '/auditoria', label: 'Auditoría', icon: History },
  { href: '/settings', label: 'Configuración General', icon: Settings },
  { href: '/pricing', label: 'Planes', icon: CreditCard }, // ✅ Corregido
];
type Company = {
  id: string;
  name: string;
  plan: string;
};

export function MainSidebar() {
  const pathname = usePathname();
  const { state, toggleSidebar } = useSidebar();
  const { userProfile } = useAuth();
  const { firestore } = useFirebase();
  const isCollapsed = state === 'collapsed';

  const companyDocRef = useMemoFirebase(() => {
    if (!firestore || !userProfile?.activeCompanyId) return null;
    return doc(firestore, 'companies', userProfile.activeCompanyId);
  }, [firestore, userProfile?.activeCompanyId]);

  const { data: company, isLoading: isCompanyLoading } = useDoc<Company>(companyDocRef);

  return (
    <Sidebar
      collapsible="icon"
      className="border-sidebar-border"
      variant="inset"
    >
      <SidebarHeader>
        <div className="flex w-full items-center justify-between p-2 pl-3">
          <div className="flex items-center gap-2 group-data-[collapsible=icon]:hidden">
            <Logo className="h-7 w-7 text-primary" />
            <h1 className="font-headline text-xl font-bold text-foreground">
              <span className="text-[#4CAF50]">Contab</span>
              <span className="text-primary">Flow</span>
            </h1>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 rounded-full"
            onClick={toggleSidebar}
          >
            {isCollapsed ? <ChevronRight /> : <ChevronLeft />}
          </Button>
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>PRINCIPAL</SidebarGroupLabel>
          <SidebarMenu>
            {principalMenu.map((item) => (
              <SidebarMenuItem key={item.href}>
                <Link href={item.href} passHref>
                  <SidebarMenuButton
                    asChild
                    isActive={pathname === item.href}
                    tooltip={{
                      children: item.label,
                      className:
                        'bg-sidebar-background text-sidebar-foreground border-sidebar-border',
                    }}
                  >
                    <span>
                      <item.icon />
                      <span>{item.label}</span>
                    </span>
                  </SidebarMenuButton>
                </Link>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>CONTABILIDAD</SidebarGroupLabel>
          <SidebarMenu>
            {contabilidadMenu.map((item) => (
              <SidebarMenuItem key={item.href}>
                <Link href={item.href} passHref>
                  <SidebarMenuButton
                    asChild
                    isActive={pathname.startsWith(item.href)}
                    tooltip={{
                      children: item.label,
                      className:
                        'bg-sidebar-background text-sidebar-foreground border-sidebar-border',
                    }}
                  >
                    <span>
                      <item.icon />
                      <span>{item.label}</span>
                    </span>
                  </SidebarMenuButton>
                </Link>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>OPERACIONES</SidebarGroupLabel>
          <SidebarMenu>
            {operacionesMenu.map((item) => (
              <SidebarMenuItem key={item.href}>
                <Link href={item.href} passHref>
                  <SidebarMenuButton
                    asChild
                    isActive={pathname.startsWith(item.href)}
                    tooltip={{
                      children: item.label,
                      className:
                        'bg-sidebar-background text-sidebar-foreground border-sidebar-border',
                    }}
                  >
                    <span>
                      <item.icon />
                      <span>{item.label}</span>
                    </span>
                  </SidebarMenuButton>
                </Link>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>REPORTES</SidebarGroupLabel>
          <SidebarMenu>
            {reportesMenu.map((item) => (
              <SidebarMenuItem key={item.href}>
                <Link href={item.href} passHref>
                  <SidebarMenuButton
                    asChild
                    isActive={pathname.startsWith(item.href)}
                    tooltip={{
                      children: item.label,
                      className:
                        'bg-sidebar-background text-sidebar-foreground border-sidebar-border',
                    }}
                  >
                    <span>
                      <item.icon />
                      <span>{item.label}</span>
                    </span>
                  </SidebarMenuButton>
                </Link>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>CONFIGURACIÓN</SidebarGroupLabel>
          <SidebarMenu>
            {configuracionMenu.map((item) => (
              <SidebarMenuItem key={item.href}>
                <Link href={item.href} passHref>
                  <SidebarMenuButton
                    asChild
                    isActive={pathname.startsWith(item.href)}
                    tooltip={{
                      children: item.label,
                      className:
                        'bg-sidebar-background text-sidebar-foreground border-sidebar-border',
                    }}
                  >
                    <span>
                      <item.icon />
                      <span>{item.label}</span>
                    </span>
                  </SidebarMenuButton>
                </Link>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            {isCompanyLoading ? (
              <div className="flex w-full items-center gap-2 p-2">
                <Skeleton className="h-8 w-8 rounded-md" />
                <div className="flex w-full flex-col gap-1 group-data-[collapsible=icon]:hidden">
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              </div>
            ) : company ? (
              <SidebarMenuButton
                tooltip={{
                  children: company.name,
                  className:
                    'bg-sidebar-background text-sidebar-foreground border-sidebar-border',
                }}
              >
                <Building />
                <div className="flex flex-col items-start">
                  <span className="font-semibold">{company.name}</span>
                  <span className="text-xs capitalize text-sidebar-foreground/70">
                    Plan {company.plan}
                  </span>
                </div>
              </SidebarMenuButton>
            ) : null}
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
