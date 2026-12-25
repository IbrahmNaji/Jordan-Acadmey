import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpenCheck, Plus, RefreshCw } from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../store/auth';
import { fetchJournalEntries, fetchTrialBalance, type BusinessUnit, type TrialBalanceRow } from '../api/accounting';
import { formatDate } from '../lib/format';

const UNITS: Array<{ value: BusinessUnit; label: string }> = [
  { value: 'ACADEMY', label: 'الأكاديمية' }, { value: 'GARAGE', label: 'الكراج' },
  { value: 'BROKERAGE', label: 'الوساطة' }, { value: 'GENERAL', label: 'عام' },
];
const TYPE_LABEL: Record<string, string> = { ASSET: 'أصول', LIABILITY: 'خصوم', EQUITY: 'حقوق ملكية', REVENUE: 'إيرادات', EXPENSE: 'مصروفات' };
type EntryLine = { accountId: string; side: 'debit' | 'credit'; amount: string };

const money = (value: string | number) => new Intl.NumberFormat('ar-SY', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value));

export default function Accounting() {
  const canPost = useAuth((state) => state.user?.role === 'ADMIN');
  const [unit, setUnit] = useState<BusinessUnit>('ACADEMY');
  const [showForm, setShowForm] = useState(false);
  const [showAccountForm, setShowAccountForm] = useState(false);
  const [newAccount, setNewAccount] = useState({ code: '', name: '', type: 'EXPENSE', parentAccountId: '' });
  const [description, setDescription] = useState('');
  const [lines, setLines] = useState<EntryLine[]>([{ accountId: '', side: 'debit', amount: '' }, { accountId: '', side: 'credit', amount: '' }]);
  const [message, setMessage] = useState('');
  const cache = useQueryClient();
  const balance = useQuery({ queryKey: ['accounting', 'balance', unit], queryFn: () => fetchTrialBalance(unit) });
  const entries = useQuery({ queryKey: ['accounting', 'entries', unit], queryFn: () => fetchJournalEntries(unit) });
  const accounts = useMemo(() => balance.data?.rows ?? [], [balance.data]);

  const postEntry = useMutation({
    mutationFn: async () => {
      const { data } = await api.post('/accounting/entries', {
        businessUnit: unit, currency: 'SYP', description,
        lines: lines.map((line) => ({ accountId: line.accountId, debit: line.side === 'debit' ? Number(line.amount) : 0, credit: line.side === 'credit' ? Number(line.amount) : 0 })),
      }, { headers: { 'Idempotency-Key': crypto.randomUUID() } });
      return data;
    },
    onSuccess: async () => {
      setMessage('تم ترحيل القيد بنجاح.'); setDescription(''); setShowForm(false);
      setLines([{ accountId: '', side: 'debit', amount: '' }, { accountId: '', side: 'credit', amount: '' }]);
      await cache.invalidateQueries({ queryKey: ['accounting'] });
    },
    onError: () => setMessage('تعذر ترحيل القيد. تحقق من توازن الطرفين وصلاحية الحسابات.'),
  });
  const createAccount = useMutation({
    mutationFn: async () => (await api.post('/accounting/accounts', {
      ...newAccount, businessUnit: unit,
      parentAccountId: newAccount.parentAccountId || undefined,
    })).data,
    onSuccess: async () => {
      setMessage('تمت إضافة الحساب إلى دليل الحسابات.'); setShowAccountForm(false);
      setNewAccount({ code: '', name: '', type: 'EXPENSE', parentAccountId: '' });
      await cache.invalidateQueries({ queryKey: ['accounting'] });
    },
    onError: () => setMessage('تعذر إضافة الحساب. تأكد من عدم تكرار الرمز ومن صحة الحساب الأب.'),
  });
  const reverseEntry = useMutation({
    mutationFn: async (id: string) => (await api.post(`/accounting/entries/${id}/reverse`)).data,
    onSuccess: async () => {
      setMessage('تم إنشاء قيد عكسي مع الاحتفاظ بالقيد الأصلي.');
      await cache.invalidateQueries({ queryKey: ['accounting'] });
    },
    onError: () => setMessage('تعذر عكس القيد. قد يكون له قيد عكسي سابق.'),
  });

  const updateLine = (index: number, patch: Partial<EntryLine>) => setLines((current) => current.map((line, i) => i === index ? { ...line, ...patch } : line));

  return <section className="space-y-5">
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div><h2 className="text-2xl font-bold text-ink-900">المحاسبة</h2><p className="mt-1 text-sm text-steel-600">دفتر قيود مزدوجة وميزان مراجعة حسب النشاط.</p></div>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="النشاط" className="rounded-xl border border-steel-200 bg-white px-3 py-2 text-sm" value={unit} onChange={(e) => setUnit(e.target.value as BusinessUnit)}>{UNITS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select>
        {canPost && <><button onClick={() => { setMessage(''); setShowAccountForm((open) => !open); }} className="inline-flex items-center gap-2 rounded-xl border border-steel-200 bg-white px-4 py-2 text-sm font-semibold text-ink-900"><Plus size={16} />حساب جديد</button><button onClick={() => { setMessage(''); setShowForm((open) => !open); }} className="inline-flex items-center gap-2 rounded-xl bg-flame-600 px-4 py-2 text-sm font-semibold text-white"><Plus size={16} />قيد يدوي</button></>}
        <button onClick={() => { void balance.refetch(); void entries.refetch(); }} aria-label="تحديث" className="rounded-xl border border-steel-200 bg-white p-2 text-steel-600"><RefreshCw size={17} /></button>
      </div>
    </header>
    {message && <p role="status" className="rounded-lg bg-blue-50 p-3 text-sm text-blue-800">{message}</p>}
    {showForm && canPost && <form onSubmit={(event) => { event.preventDefault(); setMessage(''); postEntry.mutate(); }} className="space-y-3 rounded-2xl border border-steel-200 bg-white p-4 shadow-sm">
      <h3 className="font-bold">ترحيل قيد يومية</h3>
      <label className="block text-sm">البيان<input required minLength={3} maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} className="mt-1 w-full rounded-lg border border-steel-200 px-3 py-2" /></label>
      <div className="space-y-2">{lines.map((line, index) => <div key={index} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_120px_160px_auto]">
        <select required aria-label={`الحساب ${index + 1}`} value={line.accountId} onChange={(e) => updateLine(index, { accountId: e.target.value })} className="rounded-lg border border-steel-200 px-3 py-2"><option value="">اختر الحساب</option>{accounts.map((account) => <option key={account.id} value={account.id}>{account.code} — {account.name}</option>)}</select>
        <select value={line.side} onChange={(e) => updateLine(index, { side: e.target.value as EntryLine['side'] })} className="rounded-lg border border-steel-200 px-3 py-2"><option value="debit">مدين</option><option value="credit">دائن</option></select>
        <input required min="0.01" step="0.01" type="number" placeholder="المبلغ" value={line.amount} onChange={(e) => updateLine(index, { amount: e.target.value })} className="rounded-lg border border-steel-200 px-3 py-2" />
        <button type="button" disabled={lines.length <= 2} onClick={() => setLines((all) => all.filter((_, i) => i !== index))} className="rounded-lg border px-3 py-2 text-sm disabled:opacity-40">حذف</button>
      </div>)}</div>
      <div className="flex flex-wrap justify-between gap-2"><button type="button" onClick={() => setLines((all) => [...all, { accountId: '', side: 'debit', amount: '' }])} className="rounded-lg border border-steel-200 px-3 py-2 text-sm">إضافة سطر</button><div className="flex gap-2"><button type="button" onClick={() => setShowForm(false)} className="rounded-lg border px-4 py-2 text-sm">إلغاء</button><button disabled={postEntry.isPending} className="rounded-lg bg-ink-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{postEntry.isPending ? 'جارٍ الترحيل…' : 'ترحيل القيد'}</button></div></div>
      <p className="text-xs text-steel-500">يشترط تساوي مجموع المدين والدائن. القيود المرحلة لا تُحذف.</p>
    </form>}
    {showAccountForm && canPost && <form onSubmit={(event) => { event.preventDefault(); setMessage(''); createAccount.mutate(); }} className="grid gap-3 rounded-2xl border border-steel-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-4">
      <label className="text-sm">رمز الحساب<input required minLength={2} maxLength={24} pattern="[A-Za-z0-9._-]+" value={newAccount.code} onChange={(e) => setNewAccount({ ...newAccount, code: e.target.value })} className="mt-1 w-full rounded-lg border border-steel-200 px-3 py-2" /></label>
      <label className="text-sm">اسم الحساب<input required minLength={2} maxLength={160} value={newAccount.name} onChange={(e) => setNewAccount({ ...newAccount, name: e.target.value })} className="mt-1 w-full rounded-lg border border-steel-200 px-3 py-2" /></label>
      <label className="text-sm">التصنيف<select value={newAccount.type} onChange={(e) => setNewAccount({ ...newAccount, type: e.target.value, parentAccountId: '' })} className="mt-1 w-full rounded-lg border border-steel-200 px-3 py-2">{Object.entries(TYPE_LABEL).map(([type, label]) => <option key={type} value={type}>{label}</option>)}</select></label>
      <label className="text-sm">الحساب الأب<select value={newAccount.parentAccountId} onChange={(e) => setNewAccount({ ...newAccount, parentAccountId: e.target.value })} className="mt-1 w-full rounded-lg border border-steel-200 px-3 py-2"><option value="">حساب رئيسي</option>{accounts.filter((account) => account.type === newAccount.type).map((account) => <option key={account.id} value={account.id}>{account.code} — {account.name}</option>)}</select></label>
      <div className="flex justify-end gap-2 sm:col-span-2 lg:col-span-4"><button type="button" onClick={() => setShowAccountForm(false)} className="rounded-lg border px-4 py-2 text-sm">إلغاء</button><button disabled={createAccount.isPending} className="rounded-lg bg-ink-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{createAccount.isPending ? 'جارٍ الحفظ…' : 'حفظ الحساب'}</button></div>
    </form>}
    <div className="grid gap-4 sm:grid-cols-2"><Stat label="إجمالي الأرصدة المدينة" value={balance.data?.totals.debit ?? '0.00'} /><Stat label="إجمالي الأرصدة الدائنة" value={balance.data?.totals.credit ?? '0.00'} /></div>
    <div className="overflow-x-auto rounded-2xl border border-steel-200 bg-white"><div className="flex items-center gap-2 border-b border-steel-100 p-4"><BookOpenCheck size={18} /><h3 className="font-bold">ميزان المراجعة — {UNITS.find((x) => x.value === unit)?.label}</h3></div>
      {balance.isLoading ? <p className="p-8 text-center text-sm text-steel-500">جارٍ تحميل الحسابات…</p> : balance.isError ? <p className="p-8 text-center text-sm text-red-700">تعذر تحميل ميزان المراجعة.</p> : <table className="w-full min-w-[700px] text-right text-sm"><thead className="bg-steel-50 text-steel-600"><tr><th className="p-3">الرمز</th><th className="p-3">الحساب</th><th className="p-3">التصنيف</th><th className="p-3">مدين</th><th className="p-3">دائن</th></tr></thead><tbody className="divide-y divide-steel-100">{accounts.map((account) => <AccountRow key={account.id} account={account} />)}{accounts.length === 0 && <tr><td colSpan={5} className="p-8 text-center text-steel-500">لا توجد حسابات في هذا النشاط بعد.</td></tr>}</tbody></table>}
    </div>
    <div className="overflow-x-auto rounded-2xl border border-steel-200 bg-white"><h3 className="border-b border-steel-100 p-4 font-bold">آخر القيود</h3>{entries.isLoading ? <p className="p-8 text-center text-sm text-steel-500">جارٍ تحميل القيود…</p> : entries.isError ? <p className="p-8 text-center text-sm text-red-700">تعذر تحميل القيود.</p> : <table className="w-full min-w-[780px] text-right text-sm"><thead className="bg-steel-50 text-steel-600"><tr><th className="p-3">رقم القيد</th><th className="p-3">التاريخ</th><th className="p-3">البيان</th><th className="p-3">السطور</th><th className="p-3">المبلغ</th>{canPost && <th className="p-3">إجراء</th>}</tr></thead><tbody className="divide-y divide-steel-100">{entries.data?.map((entry) => <tr key={entry.id}><td className="p-3 font-semibold">#{entry.entryNumber}</td><td className="p-3">{formatDate(entry.entryDate)}</td><td className="p-3">{entry.description}</td><td className="p-3">{entry.lines.map((line) => `${line.account.code} ${Number(line.debit) > 0 ? 'مدين' : 'دائن'}`).join(' · ')}</td><td className="p-3">{money(entry.lines.reduce((sum, line) => sum + Number(line.debit), 0))} {entry.currency}</td>{canPost && <td className="p-3">{entry.sourceType === 'JOURNAL_REVERSAL' ? 'قيد عكسي' : <button disabled={reverseEntry.isPending} onClick={() => { if (window.confirm(`إنشاء قيد عكسي للقيد رقم ${entry.entryNumber}؟`)) reverseEntry.mutate(entry.id); }} className="rounded-lg border border-red-200 px-2.5 py-1 text-xs text-red-700 disabled:opacity-50">عكس القيد</button>}</td>}</tr>)}{!entries.data?.length && <tr><td colSpan={canPost ? 6 : 5} className="p-8 text-center text-steel-500">لا توجد قيود مرحلة حتى الآن.</td></tr>}</tbody></table>}</div>
  </section>;
}

function Stat({ label, value }: { label: string; value: string }) { return <article className="rounded-2xl border border-steel-200 bg-white p-4"><p className="text-xs text-steel-600">{label}</p><p className="mt-2 text-xl font-bold text-ink-900">{money(value)} ل.س</p></article>; }
function AccountRow({ account }: { account: TrialBalanceRow }) { return <tr><td className="p-3 font-mono">{account.code}</td><td className="p-3 font-medium">{account.name}</td><td className="p-3">{TYPE_LABEL[account.type] ?? account.type}</td><td className="p-3">{account.debitBalance === '0.00' ? '—' : money(account.debitBalance)}</td><td className="p-3">{account.creditBalance === '0.00' ? '—' : money(account.creditBalance)}</td></tr>; }
