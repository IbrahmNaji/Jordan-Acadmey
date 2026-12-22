import { useCallback, useEffect, useState } from 'react';
import { GraduationCap, Plus, Search } from 'lucide-react';
import api from '../api/client';
import { createStudent, fetchStudents, updateStudent } from '../api/students';
import type { Student, StudentStatus } from '../types';
import { formatDate } from '../lib/format';

const labels: Record<StudentStatus, string> = { REGISTERED: 'مسجل', ACTIVE: 'نشط', GRADUATED: 'متخرج', WITHDRAWN: 'منسحب', SUSPENDED: 'موقوف' };

export default function Students() {
  const [items, setItems] = useState<Student[]>([]);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [enrollments, setEnrollments] = useState<Array<{ id: string; lead: { fullName: string }; courseRef?: { title: string } | null }>>([]);
  const [enrollmentId, setEnrollmentId] = useState('');
  const [studentNumber, setStudentNumber] = useState('');

  const load = useCallback(async () => {
    try { setItems((await fetchStudents({ search: search || undefined })).items); setError(''); }
    catch { setError('تعذر تحميل سجل الطلاب.'); }
  }, [search]);
  useEffect(() => { void load(); }, [load]);

  const openCreate = async () => {
    setShowCreate(true);
    try {
      const { data } = await api.get<{ items: Array<{ id: string; lead: { fullName: string }; courseRef?: { title: string } | null }> }>('/enrollments', { params: { page: 1, pageSize: 100 } });
      setEnrollments(data.items);
    } catch { setError('تعذر تحميل التسجيلات المتاحة.'); }
  };
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError('');
    try { await createStudent({ enrollmentId, studentNumber: studentNumber.trim() }); setShowCreate(false); setStudentNumber(''); await load(); }
    catch (e: unknown) { const status = (e as { response?: { status?: number } }).response?.status; setError(status === 409 ? 'رقم الطالب أو التسجيل مرتبط بسجل طالب آخر.' : 'تعذر إنشاء سجل الطالب. تحقق من البيانات والصلاحية.'); }
    finally { setBusy(false); }
  };
  const changeStatus = async (student: Student, status: StudentStatus) => {
    try { await updateStudent(student.id, { status }); await load(); }
    catch { setError('تعذر تحديث حالة الطالب.'); }
  };

  return <main className="mx-auto max-w-7xl p-4 sm:p-6">
    <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
      <div><h1 className="text-2xl font-bold text-ink-900">إدارة الطلاب</h1><p className="mt-1 text-sm text-steel-600">ملفات طلاب مرتبطة بالتسجيلات الحالية في الأكاديمية.</p></div>
      <button onClick={openCreate} className="inline-flex items-center gap-2 rounded-xl bg-flame-600 px-4 py-2.5 text-sm font-semibold text-white"><Plus size={17} /> تسجيل طالب</button>
    </div>
    <label className="mb-4 flex max-w-md items-center gap-2 rounded-xl border border-steel-200 bg-white px-3 py-2"><Search size={17} className="text-steel-500" /><input className="w-full bg-transparent text-sm outline-none" placeholder="ابحث بالاسم أو رقم الطالب أو الهاتف" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
    {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    <div className="overflow-x-auto rounded-2xl border border-steel-200 bg-white"><table className="w-full min-w-[700px] text-right text-sm"><thead className="bg-steel-50 text-steel-600"><tr><th className="p-3">رقم الطالب</th><th className="p-3">الاسم</th><th className="p-3">الدورة</th><th className="p-3">الدفعة</th><th className="p-3">تاريخ التسجيل</th><th className="p-3">الحالة</th></tr></thead><tbody className="divide-y divide-steel-100">{items.map((s) => <tr key={s.id}><td className="p-3 font-semibold">{s.studentNumber}</td><td className="p-3">{s.enrollment.lead?.fullName ?? '—'}</td><td className="p-3">{s.enrollment.courseRef?.title ?? s.enrollment.course}</td><td className="p-3">{s.enrollment.batch?.title ?? s.enrollment.batch?.code ?? '—'}</td><td className="p-3">{formatDate(s.createdAt)}</td><td className="p-3"><select aria-label={`حالة ${s.studentNumber}`} className="rounded-lg border border-steel-200 bg-white px-2 py-1" value={s.status} onChange={(e) => void changeStatus(s, e.target.value as StudentStatus)}>{Object.entries(labels).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></td></tr>)}{items.length === 0 && <tr><td colSpan={6} className="p-10 text-center text-steel-500"><GraduationCap className="mx-auto mb-2" />لا توجد سجلات طلاب بعد.</td></tr>}</tbody></table></div>
    {showCreate && <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/50 p-4"><form onSubmit={submit} className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl"><h2 className="mb-4 text-lg font-bold">إنشاء ملف طالب</h2><label className="mb-3 block text-sm">التسجيل<select required className="mt-1 w-full rounded-lg border border-steel-200 p-2" value={enrollmentId} onChange={(e) => setEnrollmentId(e.target.value)}><option value="">اختر التسجيل</option>{enrollments.map((e) => <option key={e.id} value={e.id}>{e.lead.fullName} — {e.courseRef?.title ?? 'دورة'} · {e.id.slice(0, 8)}</option>)}</select></label><label className="mb-5 block text-sm">رقم الطالب<input required minLength={3} maxLength={32} pattern="[A-Za-z0-9_-]+" className="mt-1 w-full rounded-lg border border-steel-200 p-2" value={studentNumber} onChange={(e) => setStudentNumber(e.target.value)} placeholder="مثال: JTA-2026-001" /></label><div className="flex justify-end gap-2"><button type="button" className="rounded-lg border px-4 py-2" onClick={() => setShowCreate(false)}>إلغاء</button><button disabled={busy} className="rounded-lg bg-flame-600 px-4 py-2 font-semibold text-white disabled:opacity-50">{busy ? 'جارٍ الحفظ…' : 'إنشاء'}</button></div></form></div>}
  </main>;
}
