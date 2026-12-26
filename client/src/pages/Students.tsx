import { useCallback, useEffect, useState } from 'react';
import { GraduationCap, Search } from 'lucide-react';
import { fetchStudents, updateStudent } from '../api/students';
import type { Student, StudentStatus } from '../types';
import { formatDate } from '../lib/format';

const labels: Record<StudentStatus, string> = {
  REGISTERED: 'مسجل', ACTIVE: 'نشط', GRADUATED: 'متخرج',
  WITHDRAWN: 'منسحب', SUSPENDED: 'موقوف',
};

export default function Students() {
  const [items, setItems] = useState<Student[]>([]);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      setItems((await fetchStudents({ search: search || undefined })).items);
      setError('');
    } catch {
      setError('تعذر تحميل سجل الطلاب.');
    }
  }, [search]);
  useEffect(() => { void load(); }, [load]);

  const changeStatus = async (student: Student, status: StudentStatus) => {
    try { await updateStudent(student.id, { status }); await load(); }
    catch { setError('تعذر تحديث حالة الطالب.'); }
  };

  return <main className="mx-auto max-w-7xl p-4 sm:p-6">
    <div className="mb-6">
      <h1 className="text-2xl font-bold text-ink-900">إدارة الطلاب</h1>
      <p className="mt-1 text-sm text-steel-600">يُنشأ ملف الطالب ورقمه الفريد تلقائياً مع تسجيله في الدورة والدفعة.</p>
    </div>
    <label className="mb-4 flex max-w-md items-center gap-2 rounded-xl border border-steel-200 bg-white px-3 py-2">
      <Search size={17} className="text-steel-500" />
      <input className="w-full bg-transparent text-sm outline-none" placeholder="ابحث بالاسم أو رقم الطالب أو الهاتف" value={search} onChange={(e) => setSearch(e.target.value)} />
    </label>
    {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    <div className="overflow-x-auto rounded-2xl border border-steel-200 bg-white">
      <table className="w-full min-w-[760px] text-right text-sm">
        <thead className="bg-steel-50 text-steel-600"><tr><th className="p-3">رقم الطالب</th><th className="p-3">الاسم</th><th className="p-3">الهاتف</th><th className="p-3">الدورة</th><th className="p-3">الدفعة</th><th className="p-3">تاريخ التسجيل</th><th className="p-3">الحالة</th></tr></thead>
        <tbody className="divide-y divide-steel-100">
          {items.map((student) => <tr key={student.id}>
            <td className="p-3 font-semibold">{student.studentNumber}</td>
            <td className="p-3">{student.enrollment.customer.fullName}</td>
            <td dir="ltr" className="p-3 text-right">{student.enrollment.customer.phone ?? '—'}</td>
            <td className="p-3">{student.enrollment.courseRef?.title ?? student.enrollment.course}</td>
            <td className="p-3">{student.enrollment.batch?.title ?? student.enrollment.batch?.code ?? '—'}</td>
            <td className="p-3">{formatDate(student.createdAt)}</td>
            <td className="p-3"><select aria-label={`حالة ${student.studentNumber}`} className="rounded-lg border border-steel-200 bg-white px-2 py-1" value={student.status} onChange={(e) => void changeStatus(student, e.target.value as StudentStatus)}>{Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></td>
          </tr>)}
          {items.length === 0 && <tr><td colSpan={7} className="p-10 text-center text-steel-500"><GraduationCap className="mx-auto mb-2" />لا توجد سجلات طلاب بعد.</td></tr>}
        </tbody>
      </table>
    </div>
  </main>;
}
