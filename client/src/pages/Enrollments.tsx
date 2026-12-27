import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import {
  Banknote,
  CreditCard,
  Eye,
  GraduationCap,
  Inbox,
  Plus,
  Search,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import EnrollmentStatusBadge from '../components/EnrollmentStatusBadge';
import EnrollmentDetailsModal from '../components/EnrollmentDetailsModal';
import PaymentModal from '../components/PaymentModal';
import { useCreateEnrollment, useDeleteEnrollment, useEnrollments } from '../hooks/useEnrollments';
import { fetchAcademyCourses, fetchBatches } from '../api/academy';
import { fetchRegisteredCourses } from '../api/enrollments';
import { useAuth } from '../store/auth';
import {
  COURSE_LABEL,
  ENROLLMENT_STATUS_OPTIONS,
  PAYMENT_METHOD_OPTIONS,
} from '../lib/constants';
import { formatDate, formatMoney, toNumber } from '../lib/format';
import type {
  Enrollment,
  EnrollmentStatus,
  AcademyBatch,
  AcademyCourseSummary,
} from '../types';

const PAGE_SIZE = 20;

export default function Enrollments() {
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [courseId, setCourseId] = useState('');
  const [status, setStatus] = useState<EnrollmentStatus | ''>('');
  const [page, setPage] = useState(1);
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const [paying, setPaying] = useState<Enrollment | null>(null);
  const [registering, setRegistering] = useState(false);
  const user = useAuth((state) => state.user);
  const canDelete = user?.role === 'ADMIN';
  const registeredCourses = useQuery({ queryKey: ['enrollments', 'registered-courses'], queryFn: fetchRegisteredCourses });
  const deleteEnrollment = useDeleteEnrollment();

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const enrollmentsQuery = useEnrollments({
    status: status || undefined,
    courseId: courseId || undefined,
    search: search || undefined,
    page,
    pageSize: PAGE_SIZE,
  });

  const enrollments = enrollmentsQuery.data?.items ?? [];
  const summary = enrollmentsQuery.data?.summary;
  const total = enrollmentsQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const hasFilters = search !== '' || courseId !== '' || status !== '';
  const totalFees = toNumber(summary?.totalFees);
  const collected = toNumber(summary?.collected);
  const outstanding = Math.max(0, totalFees - collected);

  const clearFilters = () => {
    setSearchInput('');
    setSearch('');
    setCourseId('');
    setStatus('');
    setPage(1);
  };

  const statCards = [
    {
      label: 'الطلاب النشطون',
      value: (summary?.active ?? 0).toLocaleString('en-US'),
      hint: `${(summary?.total ?? 0).toLocaleString('en-US')} تسجيل إجمالاً`,
      icon: GraduationCap,
      chip: 'bg-ink-900/[0.05] text-ink-700',
    },
    {
      label: 'إجمالي الرسوم',
      value: formatMoney(totalFees),
      hint: 'للتسجيلات غير الملغاة',
      icon: Banknote,
      chip: 'bg-flame-50 text-flame-700',
    },
    {
      label: 'المحصّل',
      value: formatMoney(collected),
      hint: `نسبة التحصيل ${
        totalFees ? ((collected / totalFees) * 100).toFixed(1) : '0.0'
      }%`,
      icon: Wallet,
      chip: 'bg-green-50 text-green-600',
    },
    {
      label: 'المتبقي',
      value: formatMoney(outstanding),
      hint: 'ذمم الطلاب الحالية',
      icon: CreditCard,
      chip: 'bg-amber-50 text-amber-600',
    },
  ];

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            التسجيلات والدورات
          </h1>
          <p className="mt-1 text-sm text-gray-600">
            متابعة الطلاب المسجّلين، الرسوم، والدفعات.
          </p>
        </div>
        <button type="button" onClick={() => setRegistering(true)} className="inline-flex items-center gap-2 self-start rounded-lg bg-ink-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-ink-800"><Plus size={16} />تسجيل طالب جديد</button>
      </div>

      {/* Stats */}
      {enrollmentsQuery.isLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-24 rounded-xl bg-gray-100 animate-pulse"
            />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {statCards.map(({ label, value, hint, icon: Icon, chip }) => (
            <div
              key={label}
              className="rounded-xl bg-white p-4 ring-1 ring-gray-200"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs text-gray-500">{label}</p>
                  <p className="mt-1.5 text-xl font-bold tabular-nums text-gray-900">
                    {value}
                  </p>
                  <p className="mt-1 text-[11px] text-gray-500">{hint}</p>
                </div>
                <span className={clsx('rounded-full p-2', chip)}>
                  <Icon size={18} />
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Filters */}
      <div className="rounded-xl bg-white p-3 ring-1 ring-gray-200">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <Search
              size={16}
              className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-gray-400"
            />
            <input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="ابحث باسم الطالب أو الهاتف..."
              className="w-full rounded-lg border border-gray-300 bg-white py-2 pl-3 pr-9 text-sm focus:outline-none focus:ring-2 focus:ring-flame-500"
            />
          </div>

          <select
            value={courseId}
            onChange={(e) => {
              setCourseId(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-flame-500"
          >
            <option value="">كل الدورات</option>
            {registeredCourses.data?.map((registeredCourse) => (
              <option key={registeredCourse.id} value={registeredCourse.id}>
                {registeredCourse.title}
              </option>
            ))}
          </select>

          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as EnrollmentStatus | '');
              setPage(1);
            }}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-flame-500"
          >
            <option value="">كل الحالات</option>
            {ENROLLMENT_STATUS_OPTIONS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>

          {hasFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-sm text-gray-600 hover:bg-gray-100"
            >
              <X size={14} />
              مسح
            </button>
          )}
        </div>
      </div>

      {deleteEnrollment.isError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">تعذر حذف الطالب. لم يتم حذف بياناته.</p>}

      {/* Table */}
      <div className="overflow-hidden rounded-xl bg-white ring-1 ring-gray-200">
        {enrollmentsQuery.isLoading ? (
          <TableSkeleton />
        ) : enrollmentsQuery.isError ? (
          <div className="p-6">
            <p className="text-sm text-red-700">
              تعذّر تحميل التسجيلات. تحقق من اتصال الخادم ثم أعد المحاولة.
            </p>
            <button
              type="button"
              onClick={() => enrollmentsQuery.refetch()}
              className="mt-3 rounded-lg bg-gray-100 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-200"
            >
              إعادة المحاولة
            </button>
          </div>
        ) : enrollments.length === 0 ? (
          <EmptyState
            hasFilters={hasFilters}
            onClear={clearFilters}
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-gray-50 text-gray-600">
                  <tr>
                    <Th>الطالب</Th>
                    <Th>الدورة</Th>
                    <Th>الحالة</Th>
                    <Th>البداية</Th>
                    <Th>الرسوم</Th>
                    <Th>المدفوع</Th>
                    <Th>المتبقي</Th>
                    <Th className="text-center">إجراءات</Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {enrollments.map((enrollment) => {
                    const rowTotal = toNumber(enrollment.totalFee);
                    const paid = toNumber(enrollment.paidAmount);
                    const remaining = Math.max(0, rowTotal - paid);
                    const paidPercent =
                      rowTotal > 0 ? Math.min(100, (paid / rowTotal) * 100) : 0;
                    const canPay =
                      enrollment.status !== 'CANCELLED' && remaining > 0;

                    return (
                      <tr
                        key={enrollment.id}
                        className="transition-colors hover:bg-flame-50/40"
                      >
                        <Td>
                          <span className="font-medium text-gray-900">{enrollment.customer.fullName}</span>
                          <p
                            dir="ltr"
                            className="mt-0.5 text-right text-xs tabular-nums text-gray-500"
                          >
                            {enrollment.customer.phone ?? ''}
                          </p>
                        </Td>
                        <Td className="text-gray-700">
                          <p>
                            {enrollment.courseRef?.title ??
                              COURSE_LABEL[enrollment.course] ??
                              enrollment.course}
                          </p>
                          {enrollment.batch && (
                            <p className="text-xs text-gray-400">
                              {enrollment.batch.code ??
                                enrollment.batch.title ??
                                'دفعة'}
                            </p>
                          )}
                        </Td>
                        <Td>
                          <EnrollmentStatusBadge status={enrollment.status} />
                        </Td>
                        <Td className="text-xs tabular-nums text-gray-600">
                          {formatDate(enrollment.startDate)}
                        </Td>
                        <Td className="tabular-nums text-gray-800">
                          {formatMoney(rowTotal)}
                        </Td>
                        <Td>
                          <span className="tabular-nums text-green-700">
                            {formatMoney(paid)}
                          </span>
                          <div className="mt-1 h-1.5 w-20 overflow-hidden rounded-full bg-gray-200">
                            <div
                              className="h-full rounded-full bg-green-500"
                              style={{ width: `${paidPercent}%` }}
                            />
                          </div>
                        </Td>
                        <Td
                          className={clsx(
                            'font-medium tabular-nums',
                            remaining > 0 ? 'text-amber-700' : 'text-green-700',
                          )}
                        >
                          {remaining > 0 ? formatMoney(remaining) : 'مكتمل'}
                        </Td>
                        <Td>
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => setDetailsId(enrollment.id)}
                              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-flame-700 hover:bg-flame-50"
                            >
                              <Eye size={13} />
                              تفاصيل
                            </button>
                            <button
                              type="button"
                              onClick={() => setPaying(enrollment)}
                              disabled={!canPay}
                              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-green-700 hover:bg-green-50 disabled:text-gray-500 disabled:hover:bg-transparent"
                            >
                              <Wallet size={13} />
                              دفعة
                            </button>
                            {canDelete && <button
                              type="button"
                              disabled={deleteEnrollment.isPending}
                              onClick={() => {
                                const studentName = enrollment.customer.fullName;
                                if (window.confirm(`حذف الطالب ${studentName} وتسجيله؟ سيُحذف معه سجل الدفعات والحضور المرتبط، ولا يمكن التراجع.`)) {
                                  deleteEnrollment.mutate(enrollment.id);
                                }
                              }}
                              aria-label={`حذف الطالب ${enrollment.customer.fullName}`}
                              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                            >
                              <Trash2 size={13} />
                              حذف
                            </button>}
                          </div>
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex flex-col gap-2 border-t border-gray-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-gray-500">
                {total.toLocaleString('en-US')} تسجيل — الصفحة {page} من{' '}
                {totalPages}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1 || enrollmentsQuery.isFetching}
                  className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                >
                  السابق
                </button>
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={
                    page >= totalPages || enrollmentsQuery.isFetching
                  }
                  className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                >
                  التالي
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      <EnrollmentDetailsModal
        open={!!detailsId}
        enrollmentId={detailsId ?? undefined}
        onClose={() => setDetailsId(null)}
        onPay={(enrollment) => setPaying(enrollment)}
      />

      <PaymentModal
        open={!!paying}
        enrollment={paying}
        onClose={() => setPaying(null)}
      />
      <RegisterStudentModal open={registering} onClose={() => setRegistering(false)} />
    </div>
  );
}

function Th({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <th
      className={clsx(
        'px-4 py-2.5 text-right text-xs font-semibold uppercase tracking-wide',
        className,
      )}
    >
      {children}
    </th>
  );
}

function RegisterStudentModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const create = useCreateEnrollment();
  const [courses, setCourses] = useState<AcademyCourseSummary[]>([]);
  const [batches, setBatches] = useState<AcademyBatch[]>([]);
  const [courseId, setCourseId] = useState('');
  const [batchId, setBatchId] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [studentNumber, setStudentNumber] = useState('');
  const [initialPayment, setInitialPayment] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'BANK_TRANSFER' | 'SHAM_CASH' | 'OTHER'>('CASH');
  const [error, setError] = useState('');
  const selectedCourse = courses.find((courseItem) => courseItem.id === courseId);
  const selectedBatch = batches.find((batch) => batch.id === batchId);

  useEffect(() => {
    if (!open) return;
    void fetchAcademyCourses({ status: 'PUBLISHED' }).then(setCourses).catch(() => setError('تعذر تحميل الدورات المتاحة.'));
  }, [open]);
  useEffect(() => {
    setBatchId('');
    if (!courseId) { setBatches([]); return; }
    void fetchBatches({ courseId, status: 'OPEN' }).then(setBatches).catch(() => setError('تعذر تحميل الدفعات المفتوحة.'));
  }, [courseId, courses]);

  if (!open) return null;
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setError('');
    const totalFee = Number(selectedCourse?.price);
    if (!Number.isFinite(totalFee) || totalFee <= 0) {
      setError('لا يوجد سعر صالح لهذه الدورة. أضف سعر الدورة من إدارة الأكاديمية أولاً.');
      return;
    }
    try {
      await create.mutateAsync({
        student: { fullName: fullName.trim(), phone: phone.trim() },
        ...(studentNumber.trim() ? { studentNumber: studentNumber.trim() } : {}),
        courseId, ...(batchId ? { batchId } : {}), totalFee,
        ...(Number(initialPayment) > 0 ? { initialPayment: { amount: Number(initialPayment), method: paymentMethod } } : {}),
      });
      onClose();
    } catch (reason) {
      const code = (reason as { response?: { data?: { error?: string } } }).response?.data?.error;
      setError(code === 'UNIQUE_CONSTRAINT' ? 'رقم الطالب مستخدم مسبقاً. اتركه فارغاً لإنشاء رقم تلقائي.' : 'تعذر تسجيل الطالب. راجع البيانات والدورة والدفعة.');
    }
  };

  return <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" onClick={onClose}>
    <form onSubmit={submit} onClick={(event) => event.stopPropagation()} className="max-h-[92vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
      <div><h2 className="text-xl font-bold">تسجيل طالب جديد</h2><p className="mt-1 text-sm text-gray-500">ينشئ النظام ملف الطالب ورقمه ويربطه بالتسجيل والدورة في عملية واحدة.</p></div>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm sm:col-span-2">اسم الطالب<input required minLength={2} maxLength={120} value={fullName} onChange={(event) => setFullName(event.target.value)} className="mt-1 w-full rounded-lg border p-2" /></label>
        <label className="text-sm">الهاتف<input required minLength={6} maxLength={32} value={phone} onChange={(event) => setPhone(event.target.value)} className="mt-1 w-full rounded-lg border p-2" /></label>
        <label className="text-sm">رقم الطالب <span className="text-gray-500">(اختياري)</span><input minLength={3} maxLength={32} pattern="[A-Za-z0-9_-]+" value={studentNumber} onChange={(event) => setStudentNumber(event.target.value)} placeholder="ينشأ تلقائياً إذا تُرك فارغاً" className="mt-1 w-full rounded-lg border p-2" /></label>
        <label className="text-sm">الدورة<select required value={courseId} onChange={(event) => setCourseId(event.target.value)} className="mt-1 w-full rounded-lg border p-2"><option value="">اختر الدورة</option>{courses.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
        <label className="text-sm">الدفعة<select value={batchId} onChange={(event) => setBatchId(event.target.value)} className="mt-1 w-full rounded-lg border p-2"><option value="">بدون دفعة محددة</option>{batches.map((item) => <option key={item.id} value={item.id}>{[item.title, item.code].filter(Boolean).join(' — ') || item.course?.title || item.id.slice(0, 8)}</option>)}</select></label>
        <label className="text-sm">رمز الشعبة<input readOnly value={selectedBatch?.code || '—'} aria-label="رمز الشعبة للدفعة المختارة" className="mt-1 w-full rounded-lg border bg-gray-50 p-2 text-gray-600" /></label>
        {selectedCourse && <p className="text-xs text-gray-500 sm:col-span-2">{Number(selectedCourse.price) > 0 ? 'ستُحتسب رسوم التسجيل من سعر الدورة المسجل في النظام.' : 'لا يوجد سعر مضبوط لهذه الدورة؛ أضف السعر من إدارة الأكاديمية قبل التسجيل.'}</p>}
        <label className="text-sm">دفعة عند التسجيل <span className="text-gray-500">(اختياري)</span><input type="number" min="0" step="0.01" max={selectedCourse?.price ?? undefined} value={initialPayment} onChange={(event) => setInitialPayment(event.target.value)} className="mt-1 w-full rounded-lg border p-2" /></label>
        {Number(initialPayment) > 0 && <label className="text-sm">طريقة الدفع<select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value as typeof paymentMethod)} className="mt-1 w-full rounded-lg border p-2">{PAYMENT_METHOD_OPTIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>}
      </div>
      <div className="flex justify-end gap-2 border-t pt-3"><button type="button" onClick={onClose} className="rounded-lg border px-4 py-2 text-sm">إلغاء</button><button disabled={create.isPending || !selectedCourse || Number(selectedCourse.price) <= 0} className="rounded-lg bg-ink-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{create.isPending ? 'جارٍ التسجيل…' : 'إنشاء التسجيل والطالب'}</button></div>
    </form>
  </div>;
}

function Td({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <td className={clsx('px-4 py-3 align-middle', className)}>{children}</td>
  );
}

function TableSkeleton() {
  return (
    <div className="divide-y divide-gray-100">
      {Array.from({ length: 5 }).map((_, i) => (
        <div key={i} className="grid grid-cols-8 gap-2 px-4 py-3">
          {Array.from({ length: 8 }).map((__, j) => (
            <div
              key={j}
              className="h-4 w-3/4 rounded bg-gray-100 animate-pulse"
            />
          ))}
        </div>
      ))}
    </div>
  );
}

function EmptyState({
  hasFilters,
  onClear,
}: {
  hasFilters: boolean;
  onClear: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
      <div className="rounded-full bg-gray-100 p-3 text-gray-400">
        {hasFilters ? <Inbox size={22} /> : <GraduationCap size={22} />}
      </div>
      <div>
        <p className="font-medium text-gray-900">
          {hasFilters
            ? 'لا توجد تسجيلات مطابقة للفلاتر'
            : 'لا توجد تسجيلات بعد'}
        </p>
        <p className="mt-1 text-sm text-gray-500">
          {hasFilters
            ? 'جرّب تعديل البحث أو مسح الفلاتر.'
            : 'حوّل عميلاً محتملاً إلى تسجيل لبدء متابعة الطلاب والرسوم.'}
        </p>
      </div>
      {hasFilters ? (
        <button
          type="button"
          onClick={onClear}
          className="rounded-lg px-3 py-1.5 text-sm text-flame-700 hover:bg-flame-50"
        >
          مسح الفلاتر
        </button>
      ) : (
        <p className="text-xs text-gray-500">استخدم زر «تسجيل طالب جديد» لإضافة طالب ودورته مباشرة.</p>
      )}
    </div>
  );
}
