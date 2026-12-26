import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { RefreshCw } from 'lucide-react';
import { useReportOverview } from '../hooks/useReports';
import { fetchBusinessLinesReport } from '../api/reports';
import { COURSE_LABEL } from '../lib/constants';
import { formatDate, formatMoney, formatMonthLabel, formatNumber } from '../lib/format';

const PRESETS = [{ id: '30d', label: 'آخر 30 يوماً', days: 30 }, { id: '90d', label: 'آخر 3 أشهر', days: 90 }, { id: '180d', label: 'آخر 6 أشهر', days: 180 }, { id: '365d', label: 'آخر 12 شهراً', days: 365 }] as const;
type Preset = (typeof PRESETS)[number]['id'];
function rangeFor(days: number) { const to = new Date(); const from = new Date(to.getTime() - days * 86400000); return { from: from.toISOString(), to: to.toISOString() }; }

export default function Reports() {
  const [preset, setPreset] = useState<Preset>('90d');
  const range = useMemo(() => rangeFor(PRESETS.find(item => item.id === preset)?.days ?? 90), [preset]);
  const query = useReportOverview(range);
  const business = useQuery({ queryKey: ['business-lines-report', range], queryFn: () => fetchBusinessLinesReport(range) });
  const report = query.data;
  return <div className="space-y-5">
    <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><h2 className="text-2xl font-extrabold">تقارير التشغيل</h2><p className="mt-1 text-sm text-steel-600">التسجيلات والتحصيل وأداء الأقسام خلال الفترة المحددة.</p>{report && <p className="mt-1 text-xs text-steel-500">{formatDate(report.range.from)} — {formatDate(report.range.to)}</p>}</div><div className="flex flex-wrap gap-1 rounded-lg bg-white p-1 ring-1 ring-steel-200">{PRESETS.map(option => <button key={option.id} onClick={() => setPreset(option.id)} className={clsx('rounded-md px-3 py-2 text-xs', preset === option.id ? 'bg-ink-900 text-white' : 'text-steel-600 hover:bg-paper')}>{option.label}</button>)}</div></header>
    {query.isLoading ? <div className="h-48 animate-pulse rounded-xl bg-white" /> : query.isError || !report ? <section className="rounded-xl bg-white p-6"><p>تعذّر تحميل التقرير من الخادم.</p><button className="mt-3 inline-flex items-center gap-2 text-sm text-flame-700" onClick={() => query.refetch()}><RefreshCw size={14}/>إعادة المحاولة</button></section> : <>
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{[
        ['تسجيلات جديدة', formatNumber(report.summary.newEnrollments)], ['طلاب نشطون', formatNumber(report.summary.activeStudents)], ['إيرادات الفترة', formatMoney(report.summary.revenue)], ['رسوم التسجيلات', formatMoney(report.summary.totalFees)], ['المبالغ المحصلة', formatMoney(report.summary.collected)], ['المبالغ المستحقة', formatMoney(report.summary.outstanding)],
      ].map(([label, value]) => <article key={label} className="rounded-xl border border-steel-200 bg-white p-5"><p className="text-sm text-steel-600">{label}</p><p className="mt-2 text-xl font-extrabold">{value}</p></article>)}</section>
      <section className="grid gap-4 lg:grid-cols-2"><article className="rounded-xl border border-steel-200 bg-white p-5"><h3 className="font-bold">التسجيلات حسب الدورة</h3>{report.byCourse.some(row => row.enrollments) ? <div className="mt-3 divide-y divide-steel-100">{report.byCourse.filter(row => row.enrollments).map(row => <div key={row.course} className="flex items-center justify-between gap-3 py-3"><span>{COURSE_LABEL[row.course] ?? row.course}</span><span className="text-sm text-steel-600">{formatNumber(row.enrollments)} تسجيل · مستحق {formatMoney(row.outstanding)}</span></div>)}</div> : <p className="mt-3 rounded-lg bg-paper p-4 text-sm text-steel-600">لا توجد تسجيلات في هذه الفترة.</p>}</article>
      <article className="rounded-xl border border-steel-200 bg-white p-5"><h3 className="font-bold">النشاط الشهري</h3>{report.monthly.length ? <div className="mt-3 divide-y divide-steel-100">{report.monthly.map(row => <div key={row.month} className="flex items-center justify-between gap-3 py-3"><span>{formatMonthLabel(row.month)}</span><span className="text-sm text-steel-600">{formatNumber(row.enrollments)} تسجيل · {formatMoney(row.revenue)}</span></div>)}</div> : <p className="mt-3 text-sm text-steel-600">لا توجد بيانات لهذه الفترة.</p>}</article></section>
    </>}
    <section className="rounded-xl border border-steel-200 bg-white p-5"><h3 className="font-bold">الكراج والوساطة وقطع الغيار</h3>{business.isLoading ? <p className="mt-3 text-sm text-steel-500">جارٍ تحميل بيانات الأقسام…</p> : business.isError || !business.data ? <p className="mt-3 text-sm text-red-700">تعذّر تحميل بيانات الأقسام من الخادم.</p> : <div className="mt-4 grid gap-4 md:grid-cols-3">{[
      { title: 'الكراج', rows: business.data.workshop.collected, fallback: 'لا توجد مدفوعات مسجلة.' }, { title: 'عمولات الوساطة', rows: business.data.brokerage.collected, fallback: 'لا توجد عمولات مسجلة.' },
    ].map(section => <article key={section.title} className="rounded-lg bg-paper p-4"><h4 className="font-semibold">{section.title}</h4>{section.rows.length ? section.rows.map(row => <p key={row.currency} className="mt-2 text-sm">{formatMoney(row.amount)} {row.currency}</p>) : <p className="mt-2 text-sm text-steel-600">{section.fallback}</p>}</article>)}<article className="rounded-lg bg-paper p-4"><h4 className="font-semibold">طلبات قطع الغيار</h4><p className="mt-2 text-sm">{formatNumber(business.data.parts.requests)} طلب · {formatNumber(business.data.parts.quotations)} عرض سعر</p></article></div>}</section>
  </div>;
}
