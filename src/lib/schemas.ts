import { z } from 'zod';

// ==============================================
// AUTH SCHEMAS
// ==============================================

export const loginSchema = z.object({
  email: z.string().email({ message: 'Por favor, introduce una dirección de correo electrónico válida.' }),
  password: z
    .string()
    .min(8, { message: 'La contraseña debe tener al menos 8 caracteres.' }),
});

export const signupSchema = z.object({
  name: z.string().min(2, { message: 'El nombre debe tener al menos 2 caracteres.' }),
  email: z.string().email({ message: 'Por favor, introduce una dirección de correo electrónico válida.' }),
  password: z
    .string()
    .min(8, { message: 'La contraseña debe tener al menos 8 caracteres.' }),
});

// ==============================================
// FINANCIAL REPORTS SCHEMA
// ==============================================

export const financialReportSchema = z.object({
  reportingPeriod: z.string().min(1, { message: 'El período del informe es obligatorio.' }),
  revenue: z.coerce.number().min(0, { message: 'Los ingresos deben ser un número positivo.' }),
  expenses: z.coerce.number().min(0, { message: 'Los gastos deben ser un número positivo.' }),
  assets: z.coerce.number().min(0, { message: 'Los activos deben ser un número positivo.' }),
  liabilities: z.coerce.number().min(0, { message: 'Los pasivos deben ser un número positivo.' }),
  reportType: z.enum(['chart', 'table', 'summary']),
});

// ==============================================
// COMPANY WIZARD SCHEMAS
// ==============================================

// Step 1: Company Info
export const companyInfoSchema = z.object({
  companyName: z
    .string()
    .min(1, { message: 'El nombre de la empresa es requerido.' })
    .min(3, { message: 'El nombre debe tener al menos 3 caracteres.' })
    .max(100, { message: 'El nombre no puede exceder 100 caracteres.' }),
  country: z
    .string()
    .min(1, { message: 'El país es requerido.' })
    .length(2, { message: 'Código de país inválido.' }), // ISO 3166-1 alpha-2
  currency: z
    .string()
    .min(1, { message: 'La moneda es requerida.' })
    .length(3, { message: 'Código de moneda inválido.' }), // ISO 4217
  ruc: z
    .string()
    .optional()
    .or(z.literal('')),
});

// Step 2: Plan Selection
export const planSelectionSchema = z.object({
  plan: z.enum(['trial', 'basic', 'pro', 'enterprise'], {
    required_error: 'Debes seleccionar un plan.',
  }),
});

// Complete wizard data (all steps combined)
export const completeWizardSchema = z.object({
  // Step 1
  companyName: z.string().min(3).max(100),
  country: z.string().length(2),
  currency: z.string().length(3),
  ruc: z.string().optional().or(z.literal('')),
  
  // Step 2
  plan: z.enum(['trial', 'basic', 'pro', 'enterprise']),
});

// ==============================================
// USER PROFILE SCHEMA
// ==============================================

export const userProfileSchema = z.object({
  name: z
    .string()
    .min(2, { message: 'El nombre debe tener al menos 2 caracteres.' })
    .max(100, { message: 'El nombre no puede exceder 100 caracteres.' }),
  email: z
    .string()
    .email({ message: 'Correo electrónico inválido.' }),
});

// ==============================================
// COMPANY SETTINGS SCHEMA
// ==============================================

export const companySettingsSchema = z.object({
  name: z
    .string()
    .min(3, { message: 'El nombre debe tener al menos 3 caracteres.' })
    .max(100, { message: 'El nombre no puede exceder 100 caracteres.' }),
  country: z
    .string()
    .length(2, { message: 'Código de país inválido.' }),
  currency: z
    .string()
    .length(3, { message: 'Código de moneda inválido.' }),
  ruc: z
    .string()
    .optional()
    .or(z.literal('')),
});

// ==============================================
// CONSTANTS FOR SELECTS
// ==============================================

export const COUNTRIES = [
  { code: 'EC', name: 'Ecuador', currency: 'USD' },
  { code: 'CO', name: 'Colombia', currency: 'COP' },
  { code: 'PE', name: 'Perú', currency: 'PEN' },
  { code: 'CL', name: 'Chile', currency: 'CLP' },
  { code: 'AR', name: 'Argentina', currency: 'ARS' },
  { code: 'MX', name: 'México', currency: 'MXN' },
  { code: 'US', name: 'Estados Unidos', currency: 'USD' },
  { code: 'ES', name: 'España', currency: 'EUR' },
] as const;

export const CURRENCIES = [
  { code: 'USD', name: 'Dólar Estadounidense', symbol: '$' },
  { code: 'COP', name: 'Peso Colombiano', symbol: '$' },
  { code: 'PEN', name: 'Sol Peruano', symbol: 'S/' },
  { code: 'CLP', name: 'Peso Chileno', symbol: '$' },
  { code: 'ARS', name: 'Peso Argentino', symbol: '$' },
  { code: 'MXN', name: 'Peso Mexicano', symbol: '$' },
  { code: 'EUR', name: 'Euro', symbol: '€' },
] as const;

export const PLANS = [
  {
    id: 'trial',
    name: 'Prueba',
    price: 0,
    currency: 'USD',
    description: 'Ideal para probar la plataforma',
    features: [
      'Hasta 50 transacciones/mes',
      '1 usuario',
      'Reportes básicos',
      'Soporte por email',
      '30 días de prueba',
    ],
  },
  {
    id: 'basic',
    name: 'Básico',
    price: 29,
    currency: 'USD',
    description: 'Para pequeñas empresas',
    features: [
      'Hasta 500 transacciones/mes',
      'Hasta 3 usuarios',
      'Reportes avanzados',
      'Soporte prioritario',
      'Integraciones básicas',
    ],
  },
  {
    id: 'pro',
    name: 'Profesional',
    price: 79,
    currency: 'USD',
    description: 'Para empresas en crecimiento',
    features: [
      'Transacciones ilimitadas',
      'Hasta 10 usuarios',
      'Todos los reportes',
      'Soporte 24/7',
      'Todas las integraciones',
      'API access',
      'Backup automático',
    ],
    recommended: true,
  },
  {
    id: 'enterprise',
    name: 'Empresarial',
    price: null,
    currency: 'USD',
    description: 'Solución personalizada',
    features: [
      'Todo lo de Pro',
      'Usuarios ilimitados',
      'Soporte dedicado',
      'Onboarding personalizado',
      'SLA garantizado',
      'Infraestructura dedicada',
    ],
  },
] as const;

// ==============================================
// TYPE EXPORTS
// ==============================================

export type LoginFormValues = z.infer<typeof loginSchema>;
export type SignupFormValues = z.infer<typeof signupSchema>;
export type FinancialReportFormValues = z.infer<typeof financialReportSchema>;
export type CompanyInfoFormValues = z.infer<typeof companyInfoSchema>;
export type PlanSelectionFormValues = z.infer<typeof planSelectionSchema>;
export type CompleteWizardFormValues = z.infer<typeof completeWizardSchema>;
export type UserProfileFormValues = z.infer<typeof userProfileSchema>;
export type CompanySettingsFormValues = z.infer<typeof companySettingsSchema>;
