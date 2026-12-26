import { Link } from 'react-router-dom';
import { Activity, BookOpen, Car, CircleDollarSign, GraduationCap, Wrench } from 'lucide-react';
import { useDashboardStats } from '../hooks/useReports';
import { formatMoney, formatNumber } from '../lib/format';

export default function Dashboard() {
  const query = useDashboardStats();
  const data = query.data;
  if (query.isLoading) return <div className="grid gap-4 md:grid-cols-3">{Array.from({ length: 9 }, (_, i) => <div key={i} className="h-28 animate-pulse rounded-xl bg-white ring-1 ring-steel-200" />)}</div>;
  if (query.isError || !data) return <section className="rounded-xl bg-white p-6 ring-1 ring-steel-200"><h2 className="font-bold">تعذّر تحميل لوحة التحكم</h2><p className="mt-2 text-sm text-steel-600">تحقق من اتصال الخادم ثم أعد المحاولة.</p><button className="btn-primary mt-4" onClick={() => query.refetch()}>إعادة المحاولة</button></section>;
  const cards = [
    { title: 'طلاب نشطون', value: formatNumber(data.academy.activeStudents), icon: GraduationCap, href: '/admin/students' },
    { title: 'التسجيلات', value: formatNumber(data.academy.enrollments), icon: Activity, href: '/admin/enrollments' },
    { title: 'الدورات المنشورة', value: formatNumber(data.academy.activeCourses), icon: BookOpen, href: '/admin/academy' },
    { title: 'الدفعات النشطة', value: formatNumber(data.academy.activeBatches), icon: BookOpen, href: '/admin/academy' },
    { title: 'الرسوم المستحقة', value: formatMoney(data.academy.feesDue), icon: CircleDollarSign, href: '/admin/accounting' },
    { title: 'المبالغ المحصلة', value: formatMoney(data.academy.collected), icon: CircleDollarSign, href: '/admin/accounting' },
    { title: 'عمليات الكراج', value: formatNumber(data.garage.serviceOperations), icon: Wrench, href: '/admin/operations' },
    { title: 'مركبات معروضة', value: formatNumber(data.brokerage.activeListings), icon: Car, href: '/admin/brokerage' },
    { title: 'عمليات بيع مكتملة', value: formatNumber(data.brokerage.completedDeals), icon: Car, href: '/admin/brokerage' },
  ];
  return <div className="space-y-6">
    <header><h2 className="text-2xl font-extrabold text-ink-900">ملخص التشغيل</h2><p className="mt-1 text-sm text-steel-600">أرقام محدثة من بيانات الأكاديمية والكراج والوساطة.</p></header>
    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{cards.map(({ title, value, icon: Icon, href }) => <Link key={title} to={href} className="rounded-xl border border-steel-200 bg-white p-5 transition hover:border-flame-300 hover:shadow-sm"><div className="flex items-center justify-between"><span className="text-sm font-medium text-steel-600">{title}</span><Icon size={18} className="text-flame-600" /></div><p className="mt-3 text-2xl font-extrabold text-ink-900">{value}</p></Link>)}</section>
    <section className="grid gap-4 lg:grid-cols-2">
      <article className="rounded-xl border border-steel-200 bg-white p-5"><h3 className="font-bold">الكراج والوساطة</h3><div className="mt-4 space-y-3 text-sm"><CurrencyRows label="إيرادات الكراج" rows={data.garage.revenueByCurrency} empty="لا توجد مدفوعات مسجلة."/><CurrencyRows label="عمولات الوساطة المحصلة" rows={data.brokerage.commissionsByCurrency} empty="لا توجد عمولات مسجلة."/><p className="border-t border-steel-100 pt-3 text-steel-600">مصروفات الكراج: لا تتوفر بيانات مصروفات مسجلة.</p><p className="text-steel-600">العمليات المسجلة في الكراج: {formatNumber(data.garage.serviceOperations)}</p></div></article>
      <article className="rounded-xl border border-steel-200 bg-white p-5"><h3 className="font-bold">أحدث العمليات</h3>{data.recentOperations.length ? <ul className="mt-3 divide-y divide-steel-100">{data.recentOperations.map(row => <li key={row.id} className="flex items-start justify-between gap-3 py-3"><span className="text-sm text-ink-800">{row.description}</span><time className="shrink-0 text-xs text-steel-500">{new Date(row.createdAt).toLocaleDateString('ar')}</time></li>)}</ul> : <p className="mt-3 rounded-lg bg-paper p-4 text-sm text-steel-600">لا توجد عمليات حديثة لعرضها.</p>}</article>
    </section>
  </div>;
}
function CurrencyRows({ label, rows, empty }: { label: string; rows: Array<{ currency: string; amount: string | number }>; empty: string }) {
  return <div><p className="text-steel-600">{label}</p>{rows.length ? rows.map(row => <p key={row.currency} className="mt-1 font-semibold">{formatMoney(row.amount)} {row.currency}</p>) : <p className="mt-1 text-steel-500">{empty}</p>}</div>;
}
