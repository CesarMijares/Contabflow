'use client';

import React, { createContext, useContext, useState, ReactNode } from 'react';

export type Proveedor = {
  id: string;
  nombre: string;
  ruc: string;
  email: string;
  telefono: string;
  estado: 'Activo' | 'Inactivo';
  tipoId: 'ruc' | 'cedula' | 'pasaporte';
  direccion: string;
};

interface ProveedoresContextType {
  proveedores: Proveedor[];
  addProveedor: (proveedor: Omit<Proveedor, 'id' | 'estado'>) => void;
}

const ProveedoresContext = createContext<ProveedoresContextType | undefined>(undefined);

const initialProveedores: Proveedor[] = [
    {
        id: 'prov_1',
        nombre: 'Office Supplies Co.',
        ruc: '0987654321001',
        email: 'sales@officesupplies.com',
        telefono: '042123456',
        estado: 'Activo',
        tipoId: 'ruc',
        direccion: 'Av. Principal 123',
    },
    {
        id: 'prov_2',
        nombre: 'Marketing Digital Pro',
        ruc: '0912345678001',
        email: 'contact@marketingpro.com',
        telefono: '042789012',
        estado: 'Activo',
        tipoId: 'ruc',
        direccion: 'Av. Secundaria 456',
    },
    {
        id: 'prov_3',
        nombre: 'Limpieza Total S.A.',
        ruc: '0955544332001',
        email: 'info@limpiezatotal.com',
        telefono: '042333444',
        estado: 'Inactivo',
        tipoId: 'ruc',
        direccion: 'Av. Terciaria 789',
    },
];

export function ProveedoresProvider({ children }: { children: ReactNode }) {
  const [proveedores, setProveedores] = useState<Proveedor[]>(initialProveedores);

  const addProveedor = (proveedorData: Omit<Proveedor, 'id' | 'estado'>) => {
    const newProveedor: Proveedor = {
      ...proveedorData,
      id: `prov_${new Date().getTime()}`,
      estado: 'Activo', 
    };
    setProveedores((prev) => [...prev, newProveedor]);
  };

  return (
    <ProveedoresContext.Provider value={{ proveedores, addProveedor }}>
      {children}
    </ProveedoresContext.Provider>
  );
}

export function useProveedores() {
  const context = useContext(ProveedoresContext);
  if (context === undefined) {
    throw new Error('useProveedores must be used within a ProveedoresProvider');
  }
  return context;
}
