import type { Presentacion } from '@/lib/presentations'

﻿export const TARIFAS_IVA = [
  { v: '0', l: '0%' },
  { v: '5', l: '5%' },
  { v: '15', l: '15%' },
  { v: 'NOO', l: 'NO OBJETO IMPUESTO' },
  { v: 'EXE', l: 'EXENTO IVA' },
]

export const CODIGOS_ICE = [
  { v: '3000', l: '3000 - ICE NO ESPECIFICADO' },
  { v: '3011', l: '3011 - ICE-CIGARRILLOS RUBIOS' },
  { v: '3021', l: '3021 - ICE-CIGARRILLOS NEGROS' },
  { v: '3023', l: '3023 - ICE-PRODUCTOS DEL TABACO Y SUCEDÁNEOS DEL TABACO EXCEPTO CIGARRILLOS' },
  { v: '3031', l: '3031 - ICE-BEBIDAS ALCOHÓLICAS' },
  { v: '3033', l: '3033 - ICE-ALCOHOL' },
  { v: '3041', l: '3041 - ICE-CERVEZA INDUSTRIAL' },
  { v: '3043', l: '3043 - ICE-CERVEZA ARTESANAL' },
  { v: '3051', l: '3051 - ICE-GASEOSAS' },
  { v: '3053', l: '3053 - ICE BEBIDAS GASEOSAS CON ALTO CONTENIDO DE AZUCAR' },
  { v: '3054', l: '3054 - ICE BEBIDAS GASEOSAS CON BAJO CONTENIDO DE AZUCAR' },
  { v: '3061', l: '3061 - ICE-AGUAS MINERALES' },
  { v: '3072', l: '3072 - ICE-CAMIONETAS Y FURGONES CUYO PVP SEA HASTA DE 30000 USD' },
  { v: '3073', l: '3073 - ICE-VEHÍCULOS MOTORIZADOS CUYO PVP SEA HASTA DE 20000 USD' },
  { v: '3074', l: '3074 - ICE-VEHÍCULOS MOTORIZADOS EXCEPTO CAMIONETAS Y FURGONETAS ENTRE 20000 Y 30000' },
  { v: '3075', l: '3075 - ICE-VEHÍCULOS MOTORIZADOS PVP ENTRE 30000 Y 40000' },
  { v: '3076', l: '3076 - ICE-VEHÍCULOS MOTORIZADOS CUYO PVP SEA SUPERIOR A 40000 USD' },
  { v: '3077', l: '3077 - ICE-VEHÍCULOS MOTORIZADOS CUYO PVP SUPERIOR USD 40.000 HASTA 50.000' },
  { v: '3078', l: '3078 - ICE-VEHÍCULOS MOTORIZADOS CUYO PVP SUPERIOR USD 50.000 HASTA 60.000' },
  { v: '3079', l: '3079 - ICE-VEHÍCULOS MOTORIZADOS CUYO PVP SUPERIOR USD 60.000 HASTA 70.000' },
  { v: '3080', l: '3080 - ICE-VEHÍCULOS MOTORIZADOS CUYO PVP SUPERIOR USD 70.000' },
  { v: '3081', l: '3081 - ICE-AVIONES, TRICARES, YATES, BARCOS DE REC' },
  { v: '3092', l: '3092 - ICE-SERVICIOS DE TELEVISIÓN PREPAGADA' },
  { v: '3093', l: '3093 - ICE-SERVICIOS TELEFONÍA' },
  { v: '3101', l: '3101 - ICE BEBIDAS ENERGIZANTES' },
  { v: '3111', l: '3111 - ICE BEBIDAS NO ALCOHOLICAS' },
  { v: '3171', l: '3171 - ICE VEHÍCULOS HÍBRIDOS O ELÉCTRICOS CUYO PVP SEA DE HASTA USD. 35.000' },
  { v: '3172', l: '3172 - ICE VEHIC HÍBRIDOS O ELÉCTRICOS CUYO PVP MAYOR A USD. 35.000 HASTA USD 40.000' },
  { v: '3173', l: '3173 - ICE VEHIC HÍBRIDOS O ELÉCTRICOS CUYO PVP MAYOR A USD. 40.000 HASTA USD 50.000' },
  { v: '3175', l: '3175 - ICE VEHIC HÍBRIDOS O ELÉCTRICOS CUYO PVP MAYOR A USD. 60.000 HASTA USD 70.000' },
  { v: '3176', l: '3176 - ICE VEHIC HÍBRIDOS O ELÉCTRICOS CUYO PVP MAYOR A USD. 70.000' },
  { v: '3532', l: '3532 - ICE IMPOR. ALCOHOL SENAE' },
  { v: '3533', l: '3533 - ICE IMPOR. BEBIDAS ALCOHÓLICAS SENAE' },
  { v: '3541', l: '3541 - ICE CERVEZA INDUSTRIAL' },
  { v: '3542', l: '3542 - ICE CIGARRILLOS RUBIOS SENAE' },
  { v: '3543', l: '3543 - ICE CIGARRILLOS NEGROS SENAE' },
  { v: '3544', l: '3544 - ICE PRODUCTOS DEL TABACO Y SUCEDANEOS DEL TABACO EXCEPTO CIGARRILLOS CAE' },
  { v: '3545', l: '3545 - ICE CERVEZA ARTESANAL SENAE' },
  { v: '3551', l: '3551 - ICE BEBIDAS GASEOSAS CAE' },
  { v: '3552', l: '3552 - ICE BEBIDAS GASEOSAS CON ALTO CONTENIDO DE AZUCAR SENAE' },
  { v: '3553', l: '3553 - ICE BEBIDAS GASEOSAS CON BAJO CONTENIDO DE AZUCAR SENAE' },
  { v: '3581', l: '3581 - ICE AERONAVES CAE' },
  { v: '3582', l: '3582 - ICE AVIONES, AVIONETAS Y HELICOPTEROS EXCT. AQUELLOS DESTINADOS AL TRANS. CAE' },
  { v: '3601', l: '3601 - ICE BEBIDAS ENERGIZANTES SENAE' },
  { v: '3602', l: '3602 - ICE BEBIDAS NO ALCOHOLICAS SENAE' },
  { v: '3610', l: '3610 - ICE-PERFUMES Y AGUAS DE TOCADOR' },
  { v: '3620', l: '3620 - ICE-VIDEOJUEGOS' },
  { v: '3630', l: '3630 - ICE-ARMAS DE FUEGO, ARMAS DEPORTIVAS Y MUNICIONES' },
  { v: '3640', l: '3640 - ICE-FOCOS INCANDESCENTES' },
  { v: '3650', l: '3650 - ICE-SERVICIOS DE CASINOS, SALAS DE JUEGO Y OTROS JUEGOS DE AZAR' },
  { v: '3660', l: '3660 - ICE-CUOTAS MEMBRESIAS AFILIACIONES ACCIONES' },
  { v: '3670', l: '3670 - ICE COCINAS, CALEFONES Y OTROS DE USO DOMÉSTICO A GAS SRI' },
  { v: '3680', l: '3680 - ICE FUNDAS PLASTICAS' },
  { v: '3681', l: '3681 - ICE SERVICIOS DE TELEFONIA MOVIL PERSONAS NATURALES' },
  { v: '3682', l: '3682 - ICE CONSUMIBLES TABACO CALENTADO Y LIQUIDOS CON NICOTINA SRI' },
  { v: '3683', l: '3683 - ICE CONSUMIBLES TABACO CALENTADO Y LIQUIDOS CON NICOTINA SENAE' },
  { v: '3684', l: '3684 - ICE VEHICULOS MOTORIZADOS CAMIONETAS Y DE RESCATE CUYO PVP SEA HASTA DE 30000' },
  { v: '3710', l: '3710 - ICE PERFUMES AGUAS DE TOCADOR CAE' },
  { v: '3720', l: '3720 - ICE VIDEO JUEGOS CAE' },
  { v: '3730', l: '3730 - ICE IMPORTACIONES ARMAS DE FUEGO, ARMAS DEPORTIVAS Y MUNICIONES CAE' },
  { v: '3740', l: '3740 - ICE FOCOS INCANDECENTES CAE' },
  { v: '3770', l: '3770 - ICE COCINAS, CALEFONES Y OTROS DE USO DOMÉSTICO A GAS SENAE' },
  { v: '3870', l: '3870 - ICE-CAMIONETAS Y FURGONES CUYO PVP SEA HASTA DE 30000 USD SENAE' },
  { v: '3871', l: '3871 - ICE-VEHÍCULOS MOTORIZADOS CUYO PVP SEA HASTA DE 20000 USD SENAE' },
  { v: '3872', l: '3872 - ICE-VEH MOTORIZADOS EXCEPTO CAMIONETAS Y FURGONETAS ENTRE 20000 Y 30000 SENAE' },
  { v: '3873', l: '3873 - ICE-VEHÍCULOS MOTORIZADOS PVP ENTRE 30000 Y 40000 SENAE' },
  { v: '3874', l: '3874 - ICE-VEHÍCULOS MOTORIZADOS CUYO PVP SUPERIOR USD 40.000 HASTA 50.000 SENAE' },
  { v: '3875', l: '3875 - ICE-VEHÍCULOS MOTORIZADOS CUYO PVP SUPERIOR USD 50.000 HASTA 60.000 SENAE' },
  { v: '3876', l: '3876 - ICE-VEHÍCULOS MOTORIZADOS CUYO PVP SUPERIOR USD 60.000 HASTA 70.000 SENAE' },
  { v: '3877', l: '3877 - ICE-VEHÍCULOS MOTORIZADOS CUYO PVP SUPERIOR USD 70.000 SENAE' },
  { v: '3878', l: '3878 - ICE-AVIONES, TRICARES, YATES, BARCOS DE REC SENAE' },
  { v: '3880', l: '3880 - ICE VEHÍCULOS HÍBRIDOS O ELÉCTRICOS CUYO PVP SEA DE HASTA USD. 35.000 SENAE' },
  { v: '3881', l: '3881 - ICE VEH HÍBRID O ELÉCTRICOS CUYO PVP MAYOR A USD. 35.000 HASTA USD 40.000 SENAE' },
  { v: '3882', l: '3882 - ICE VEH HÍBRID O ELÉCTRICOS CUYO PVP MAYOR A USD. 40.000 HASTA USD 50.000 SENAE' },
  { v: '3883', l: '3883 - ICE VEH HÍBRID O ELÉCTRICOS CUYO PVP MAYOR A USD. 50.000 HASTA USD 60.000 SENAE' },
  { v: '3884', l: '3884 - ICE VEH HÍBRID O ELÉCTRICOS CUYO PVP MAYOR A USD. 60.000 HASTA USD 70.000 SENAE' },
  { v: '3885', l: '3885 - ICE VEH HÍBRID O ELÉCTRICOS CUYO PVP MAYOR A USD. 70.000 SENAE' },
]

/** Fila del formulario: id vacío = nueva. */
export type PresentacionForm = { id: string; nombre: string; factor: number | string; precio: number | string; codigo_barras?: string }

export type Producto = {
  id: string
  codigo_principal: string
  codigo_auxiliar?: string
  codigo_barras?: string
  nombre: string
  tipo?: 'producto' | 'servicio'
  categoria_id?: string
  categoria_nombre?: string
  proveedor_ids?: string[]
  proveedor_nombres?: string[]
  proveedor_rucs?: string[]
  proveedor_principal_id?: string | null
  proveedor_principal_nombre?: string | null
  image_url?: string | null
  image_pathname?: string | null
  image_name?: string | null
  unidad_medida?: string
  presentaciones?: Presentacion[]
  cantidad?: number
  stock_minimo?: number | null
  costo_promedio?: number
  precio_unitario: number
  info_adicional?: string
  tarifa_iva: string
  aplica_iva_turismo: boolean
  aplica_ice: boolean
  codigo_ice?: string
  created_at: string
  updated_at?: string
}

export type Categoria = {
  id: string
  nombre: string
  descripcion?: string
  created_at: string
  updated_at?: string
}

export type Proveedor = {
  id: string
  nombre: string
  ruc?: string
  email?: string
  telefono?: string
  estado?: 'Activo' | 'Inactivo'
}

export const DEFAULT_FORM = {
  codigo_principal: '',
  codigo_auxiliar: '',
  codigo_barras: '',
  nombre: '',
  tipo: 'producto',
  categoria_id: '',
  proveedor_principal_id: '',
  proveedores: [] as string[],
  presentaciones: [] as PresentacionForm[],
  image_url: '',
  image_pathname: '',
  image_name: '',
  unidad_medida: 'unidad',
  cantidad: 0,
  stock_minimo: '' as number | string,
  precio_unitario: 0,
  info_adicional: '',
  tarifa_iva: '',
  aplica_iva_turismo: false,
  aplica_ice: false,
  codigo_ice: '3000',
}

export const DEFAULT_CATEGORY_FORM = {
  nombre: '',
  descripcion: '',
}

export const UNIT_OPTIONS = [
  'unidad',
  'gramos',
  'kilogramos',
  'libras',
  'mililitros',
  'litros',
  'galones',
] as const

export const PER_PAGE = 10
export const MAX_PRODUCT_IMAGE_SIZE_MB = 2
export const MAX_PRODUCT_IMAGE_SIZE = MAX_PRODUCT_IMAGE_SIZE_MB * 1024 * 1024
export const ALLOWED_PRODUCT_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp']


