'use client';

import { getFunctions, httpsCallable } from 'firebase/functions';
import { initializeFirebase } from '@/firebase';

// Helper to get Firebase Functions instance
function getFirebaseFunctions() {
  const { firebaseApp } = initializeFirebase();
  return getFunctions(firebaseApp, 'us-central1'); // Specify region if necessary
}

// Interface for the data sent to the postJournalEntry function
interface PostJournalEntryData {
  companyId: string;
  date: string;
  description: string;
  reference: {
    module: string;
    operationId: string;
  };
  lines: {
    accountId: string;
    accountCode: string;
    accountName: string;
    debe: number;
    haber: number;
  }[];
}

// Interface for the data sent to the reverseJournalEntry function
interface ReverseJournalEntryData {
    companyId: string;
    entryId: string;
}

/**
 * Calls the `postJournalEntry` Cloud Function to create a new accounting entry.
 * @param data The journal entry data.
 * @returns A promise that resolves with the result of the function call.
 */
export async function postJournalEntry(data: PostJournalEntryData) {
  const functions = getFirebaseFunctions();
  const callable = httpsCallable<PostJournalEntryData, { success: boolean; entryId: string }>(functions, 'postJournalEntry');
  const result = await callable(data);
  return result.data;
}


/**
 * Calls the `reverseJournalEntry` Cloud Function to reverse an existing accounting entry.
 * @param data The data containing companyId and the entryId to reverse.
 * @returns A promise that resolves with the result of the function call.
 */
export async function reverseJournalEntry(data: ReverseJournalEntryData) {
    const functions = getFirebaseFunctions();
    const callable = httpsCallable<ReverseJournalEntryData, { success: boolean; newEntryId: string }>(functions, 'reverseJournalEntry');
    const result = await callable(data);
    return result.data;
}
