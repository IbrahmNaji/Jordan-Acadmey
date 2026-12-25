import api from './client';

export type BusinessUnit = 'ACADEMY' | 'GARAGE' | 'BROKERAGE' | 'GENERAL';
export interface TrialBalanceRow {
  id: string; code: string; name: string; type: string; businessUnit: BusinessUnit;
  debit: string; credit: string; debitBalance: string; creditBalance: string;
}
export interface JournalEntry {
  id: string; entryNumber: number; businessUnit: BusinessUnit; currency: string;
  entryDate: string; description: string; sourceType: string | null;
  lines: Array<{ id: string; debit: string; credit: string; account: { code: string; name: string } }>;
}

export async function fetchTrialBalance(businessUnit: BusinessUnit) {
  const { data } = await api.get<{ rows: TrialBalanceRow[]; totals: { debit: string; credit: string } }>('/accounting/trial-balance', { params: { businessUnit } });
  return data;
}

export async function fetchJournalEntries(businessUnit: BusinessUnit) {
  const { data } = await api.get<{ items: JournalEntry[] }>('/accounting/entries', { params: { businessUnit, pageSize: 50 } });
  return data.items;
}
