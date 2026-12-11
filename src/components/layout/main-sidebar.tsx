'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  FileSpreadsheet,
  CreditCard,
  Users,
  ShoppingCart,
  Warehouse,
  ClipboardList,
  Wallet,
  Network,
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
  BadgeDollarSign,
  Package,
  FlaskConical,
  History,
  FileMinus,
  FilePlus2,
  Percent,
  Truck,
  FileSignature,
  HandCoins,
  Lock,
  Bell,
  ScanLine,
  FileText,
  LifeBuoy,
  Calculator,
  Briefcase,
  HelpCircle,
  Inbox,
  UserRoundCheck,
  type LucideIcon,
} from 'lucide-react';
import { useCompanyAccess } from '@/hooks/use-company-access';
import { useAuth } from '@/contexts/auth-context';
import { Skeleton } from '../ui/skeleton';
import { evaluateAccess, formatPlanName } from '@/lib/access-control';

const principalMenu = [
  { href: '/dashboard', label: 'Resumen', icon: Home },
  { href: '/notificaciones', label: 'Notificaciones', icon: Bell },
  { href: '/ayuda', label: 'Ayuda', icon: HelpCircle },
  { href: '/soporte', label: 'Soporte', icon: LifeBuoy },
];
const contabilidadMenu = [
  { href: '/plan-de-cuentas', label: 'Plan de Cuentas', icon: BookCopy, tourId: 'sidebar-plan-cuentas' },
  { href: '/saldos-iniciales', label: 'Saldos iniciales', icon: FileSpreadsheet },
  { href: '/libro-diario', label: 'Libro Diario', icon: BookOpen, tourId: 'sidebar-libro-diario' },
  { href: '/libro-mayor', label: 'Libro Mayor', icon: Book },
  { href: '/asientos', label: 'Asientos', icon: ClipboardPlus },
  { href: '/balance-comprobacion', label: 'Balance de Comprobación', icon: Scale },
  { href: '/estados-financieros', label: 'Estados Financieros', icon: AreaChart },
  { href: '/centros-costo', label: 'Centros de costo', icon: Network },
  { href: '/notas-credito', label: 'Notas de Crédito', icon: FileMinus },
  { href: '/notas-debito', label: 'Notas de Débito', icon: FilePlus2 },
  { href: '/retenciones', label: 'Retenciones', icon: Percent },
  { href: '/guias-remision', label: 'Guías de remisión', icon: Truck },
  { href: '/liquidaciones-compra', label: 'Liquidaciones de compra', icon: FileSignature },
  { href: '/activos-fijos', label: 'Activos fijos', icon: Warehouse },
  { href: '/periodos', label: 'Períodos', icon: CalendarDays },
];
const operacionesMenu = [
  { href: '/clientes', label: 'Clientes', icon: Users },
  { href: '/cuentas-por-cobrar', label: 'Cuentas por Cobrar', icon: HandCoins },
  { href: '/proveedores', label: 'Proveedores', icon: ShoppingCart },
  { href: '/compras', label: 'Compras', icon: ShoppingCart },
  { href: '/comprobantes-recibidos', label: 'Comprobantes recibidos', icon: Inbox },
  { href: '/cuentas-por-pagar', label: 'Cuentas por Pagar', icon: HandCoins },
  { href: '/inventario', label: 'Inventario', icon: Package, tourId: 'sidebar-inventario' },
  { href: '/produccion', label: 'Producción', icon: FlaskConical },
  { href: '/facturacion', label: 'Fact. Electrónica', icon: ClipboardList },
  { href: '/facturacion-fisica', label: 'POS Ventas', icon: BadgeDollarSign },
  { href: '/tesoreria', label: 'Tesorería', icon: Wallet },
  { href: '/nomina', label: 'Nómina e IESS', icon: UserRoundCheck },
  { href: '/conciliacion', label: 'Conciliación Bancaria', icon: ArrowRightLeft },
];
const reportesMenu = [{ href: '/reports', label: 'Reportes', icon: BarChart3 }];
const configuracionMenu = [
  { href: '/empresas', label: 'Empresas', icon: Building },
  { href: '/usuarios-roles', label: 'Usuarios y Roles', icon: Users },
  { href: '/configuracion-fiscal', label: 'Configuración Fiscal', icon: ReceiptText },
  { href: '/scanner-diagnostico', label: 'Scanner Local', icon: ScanLine },
  { href: '/tributos-sri', label: 'Módulos Tributarios', icon: ClipboardList },
  { href: '/conciliacion-tributaria', label: 'Conciliación tributaria', icon: Calculator },
  { href: '/seguridad', label: 'Seguridad', icon: Shield },
  { href: '/terminos', label: 'Términos y Privacidad', icon: FileText },
  { href: '/auditoria', label: 'Auditoría', icon: History },
  { href: '/settings', label: 'Configuración General', icon: Settings },
  { href: '/pricing', label: 'Planes', icon: CreditCard },
  { href: '/mi-suscripcion', label: 'Mi suscripción', icon: CreditCard },
];

const getPlanColor = (plan?: string | null) => {
  switch (plan?.toLowerCase()) {
    case 'pro':
    case 'profesional':
      return 'from-purple-500 to-pink-500';
    case 'basic':
    case 'básico':
      return 'from-blue-500 to-blue-600';
    default:
      return 'from-gray-400 to-gray-500';
  }
};

function NavItem({
  href,
  label,
  icon: Icon,
  active,
  tourId,
  disabled,
  disabledReason,
}: {
  href: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  tourId?: string;
  disabled?: boolean;
  disabledReason?: string | null;
}) {
  if (disabled) {
    return (
      <div
        data-tour={tourId}
        title={disabledReason || 'No disponible'}
        className="mx-2 flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-gray-400 opacity-70"
      >
        <Icon className="h-5 w-5 shrink-0" />
        <span className="flex-1">{label}</span>
        <Lock className="h-4 w-4 shrink-0" />
      </div>
    );
  }

  return (
    <Link
      href={href}
      data-tour={tourId}
      className={`mx-2 flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-all ${
        active
          ? 'bg-gradient-to-r from-blue-50 to-blue-100 text-blue-700 font-semibold shadow-sm'
          : 'text-gray-700 hover:bg-gray-50'
      }`}
    >
      <Icon className="h-5 w-5 shrink-0" />
      <span>{label}</span>
    </Link>
  );
}

function NavGroup({
  label,
  items,
  pathname,
  currentRole,
  currentPlan,
  subscriptionStatus,
  companyStatus,
}: {
  label: string;
  items: { href: string; label: string; icon: LucideIcon; tourId?: string }[];
  pathname: string;
  currentRole?: string | null;
  currentPlan?: string | null;
  subscriptionStatus?: string | null;
  companyStatus?: string | null;
}) {
  return (
    <div className="mb-1">
      <p className="px-4 py-2 text-xs font-semibold uppercase tracking-wider text-gray-400">
        {label}
      </p>
      {items.map((item) => (
        <NavItem
          key={item.href}
          href={item.href}
          label={item.label}
          icon={item.icon}
          tourId={item.tourId}
          disabled={
            !evaluateAccess(item.href, {
              role: currentRole,
              plan: currentPlan,
              subscriptionStatus,
              companyStatus,
            }).allowed
          }
          disabledReason={
            evaluateAccess(item.href, {
              role: currentRole,
              plan: currentPlan,
              subscriptionStatus,
              companyStatus,
            }).reason
          }
          active={
            label === 'Principal'
              ? pathname === item.href
              : pathname.startsWith(item.href)
          }
        />
      ))}
    </div>
  );
}

export function MainSidebar({}: { onClose?: () => void }) {
  const pathname = usePathname();
  const { company, plan, role, subscriptionStatus, companyStatus, isLoading } = useCompanyAccess();
  const { userProfile } = useAuth();
  // Vista para estudios contables (ítem 52): solo con acceso a 2 o más empresas.
  const esEstudio = (userProfile?.companyIds?.length ?? 0) >= 2;
  const principal = esEstudio ? [principalMenu[0], { href: '/estudio', label: 'Mi estudio', icon: Briefcase }, ...principalMenu.slice(1)] : principalMenu;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="border-b border-gray-100 px-4 py-4 shrink-0">
        <div className="flex flex-col gap-1">
          <h1 className="text-[2rem] font-bold leading-none">
            <span className="text-[#4CAF50]">Contab</span>
            <span className="text-primary">Flow</span>
          </h1>
          <p className="text-sm font-medium text-gray-600">Contabilidad Automática</p>
        </div>
      </div>

      {!isLoading && company && (
        <div className="px-3 py-3 shrink-0">
          <div className={`bg-gradient-to-r ${getPlanColor(plan)} rounded-lg p-2.5`}>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-white/80">Plan Actual</p>
                <p className="text-sm font-bold capitalize text-white">{formatPlanName((plan as any) || 'trial')}</p>
              </div>
              <CreditCard className="h-5 w-5 text-white/80" />
            </div>
          </div>
        </div>
      )}

      <nav className="flex-1 overflow-y-auto py-2">
        <NavGroup
          label="Principal"
          items={principal.map((item) => ({
            ...item,
            tourId: item.href === '/dashboard' ? 'sidebar-dashboard' : undefined,
          }))}
          pathname={pathname}
          currentRole={role}
          currentPlan={plan}
          subscriptionStatus={subscriptionStatus}
          companyStatus={companyStatus}
        />
        <NavGroup label="Contabilidad" items={contabilidadMenu} pathname={pathname} currentRole={role} currentPlan={plan} subscriptionStatus={subscriptionStatus} companyStatus={companyStatus} />
        <NavGroup label="Operaciones" items={operacionesMenu} pathname={pathname} currentRole={role} currentPlan={plan} subscriptionStatus={subscriptionStatus} companyStatus={companyStatus} />
        <NavGroup label="Reportes" items={reportesMenu} pathname={pathname} currentRole={role} currentPlan={plan} subscriptionStatus={subscriptionStatus} companyStatus={companyStatus} />
        <NavGroup label="Configuración" items={configuracionMenu} pathname={pathname} currentRole={role} currentPlan={plan} subscriptionStatus={subscriptionStatus} companyStatus={companyStatus} />
      </nav>

      <div className="border-t border-gray-100 p-3 shrink-0">
        {isLoading ? (
          <div className="flex items-center gap-3 p-1">
            <Skeleton className="h-9 w-9 shrink-0 rounded-lg" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3.5 w-3/4" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          </div>
        ) : company ? (
          <div className="flex items-center gap-3 rounded-lg bg-gray-50 p-2">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-blue-500 to-blue-600">
              <Building className="h-4 w-4 text-white" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-gray-900">{company.name}</p>
              <p className="text-xs capitalize text-gray-500">Plan {formatPlanName((plan as any) || 'trial')}</p>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}



