'use client';
import { initializeFirebase } from '@/firebase/init';

interface JournalLine {
  accountId: string;
  accountCode: string;
  accountName: string;
  debe: number;
  haber: number;
}

interface JournalEntryData {
  companyId: string;
  date: string;
  description: string;
  reference?: {
    module?: string;
    operationId?: string;
  };
  lines: JournalLine[];
}

interface ReverseEntryData {
  companyId: string;
  entryId: string;
}

/**
 * Registra un nuevo asiento contable
 */
export async function postJournalEntry(data: JournalEntryData) {
  const { auth } = initializeFirebase();
  const user = auth.currentUser;
  
  if (!user) {
    throw new Error('Usuario no autenticado');
  }
  
  const token = await user.getIdToken();
  
  try {
    console.log('🔵 Llamando a API /api/accounting/post-entry con:', data);
    
    const response = await fetch('/api/accounting/post-entry', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      },
      body: JSON.stringify(data),
    });
    
    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(errorData.error || 'Error al registrar el asiento contable');
    }
    
    const result = await response.json();
    console.log('✅ Asiento contable creado:', result);
    
    return result;
    
  } catch (error: any) {
    console.error("❌ Error al registrar asiento:", error);
    throw error;
  }
}

/**
 * Revierte un asiento contable existente
 */
export async function reverseJournalEntry(data: ReverseEntryData) {
  const { auth } = initializeFirebase();
  const user = auth.currentUser;
  
  if (!user) {
    throw new Error('Usuario no autenticado');
  }
  
  const token = await user.getIdToken();
  
  try {
    console.log('🔵 Llamando a API /api/accounting/reverse-entry con:', data);
    
    const response = await fetch('/api/accounting/reverse-entry', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      },
      body: JSON.stringify(data),
    });
    
    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(errorData.error || 'Error al revertir el asiento');
    }
    
    const result = await response.json();
    console.log('✅ Asiento revertido:', result);
    
    return result;
    
  } catch (error: any) {
    console.error("❌ Error al revertir asiento:", error);
    throw error;
  }
}

export async function saveJournalDraft(data: JournalEntryData, draftId?: string) {
  const { auth } = initializeFirebase();
  const user = auth.currentUser;

  if (!user) {
    throw new Error('Usuario no autenticado');
  }

  const token = await user.getIdToken();
  const endpoint = draftId ? `/api/accounting/drafts/${draftId}` : '/api/accounting/drafts';

  const response = await fetch(endpoint, {
    method: draftId ? 'PATCH' : 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(data),
  });

  const result = await response.json();
  if (!response.ok) {
    throw new Error(result.error || 'Error al guardar el borrador');
  }

  return result;
}

export async function publishJournalDraft(companyId: string, draftId: string) {
  const { auth } = initializeFirebase();
  const user = auth.currentUser;

  if (!user) {
    throw new Error('Usuario no autenticado');
  }

  const token = await user.getIdToken();
  const response = await fetch(`/api/accounting/drafts/${draftId}/publish`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ companyId }),
  });

  const result = await response.json();
  if (!response.ok) {
    throw new Error(result.error || 'Error al publicar el borrador');
  }

  return result;
}

export async function deleteJournalDraft(companyId: string, draftId: string) {
  const { auth } = initializeFirebase();
  const user = auth.currentUser;

  if (!user) {
    throw new Error('Usuario no autenticado');
  }

  const token = await user.getIdToken();
  const response = await fetch(
    `/api/accounting/drafts/${draftId}?companyId=${encodeURIComponent(companyId)}`,
    {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    }
  );

  const result = await response.json();
  if (!response.ok) {
    throw new Error(result.error || 'Error al eliminar el borrador');
  }

  return result;
}
