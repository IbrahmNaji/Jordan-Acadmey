import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { authenticate, requirePermission } from '../../middleware/auth';
import type { AuthUser } from '../../middleware/auth';
import { asyncHandler } from '../../utils/asyncHandler';

const router = Router();
router.use(authenticate);
const round2 = (n: number) => Math.round(n * 100) / 100;
const monthKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
const scopeEnrollments = (user: AuthUser): Prisma.EnrollmentWhereInput => user.role === 'AGENT' ? { assignedToId: user.id } : {};

router.get('/dashboard', asyncHandler(async (req, res) => {
  const user = req.user!;
  const enrollmentScope = scopeEnrollments(user);
  const workshopScope: Prisma.WorkshopWorkOrderWhereInput = user.role === 'AGENT' ? { technicianId: user.id } : {};
  const listingScope: Prisma.VehicleListingWhereInput = user.role === 'AGENT' ? { assignedToId: user.id } : {};
  const dealScope: Prisma.BrokerageDealWhereInput = user.role === 'AGENT' ? { listing: { assignedToId: user.id } } : {};
  const commissionScope: Prisma.CommissionPaymentWhereInput = user.role === 'AGENT' ? { agreement: { deal: { listing: { assignedToId: user.id } } } } : {};
  const [activeStudents, enrollments, activeCourses, activeBatches, feeRows, workshopOrders, garagePayments, activeListings, completedDeals, commissions, latestEnrollments, latestGarageOrders, latestBrokerageDeals] = await Promise.all([
    prisma.student.count({ where: { status: { in: ['REGISTERED', 'ACTIVE'] }, enrollment: enrollmentScope } }),
    prisma.enrollment.count({ where: { ...enrollmentScope, status: { not: 'CANCELLED' } } }),
    prisma.course.count({ where: { status: 'PUBLISHED' } }),
    prisma.courseBatch.count({ where: { status: { in: ['OPEN', 'ONGOING'] } } }),
    prisma.enrollment.findMany({ where: { ...enrollmentScope, status: { not: 'CANCELLED' } }, select: { totalFee: true, paidAmount: true } }),
    prisma.workshopWorkOrder.count({ where: { ...workshopScope, status: { not: 'CANCELLED' } } }),
    prisma.workshopPayment.groupBy({ by: ['currency'], where: { workOrder: workshopScope }, _sum: { amount: true } }),
    prisma.vehicleListing.count({ where: { ...listingScope, status: 'APPROVED' } }),
    prisma.brokerageDeal.count({ where: { ...dealScope, status: 'COMPLETED' } }),
    prisma.commissionPayment.groupBy({ by: ['currency'], where: commissionScope, _sum: { amount: true } }),
    prisma.enrollment.findMany({ where: enrollmentScope, take: 5, orderBy: { createdAt: 'desc' }, select: { id: true, createdAt: true, customer: { select: { fullName: true } }, student: { select: { studentNumber: true } } } }),
    prisma.workshopWorkOrder.findMany({ where: workshopScope, take: 5, orderBy: { createdAt: 'desc' }, select: { id: true, status: true, createdAt: true, request: { select: { customer: { select: { fullName: true } } } } } }),
    prisma.brokerageDeal.findMany({ where: { ...dealScope, status: 'COMPLETED' }, take: 5, orderBy: { completedAt: 'desc' }, select: { id: true, createdAt: true, completedAt: true, listing: { select: { make: true, model: true } } } }),
  ]);
  const feesDue = feeRows.reduce((sum, row) => sum + Math.max(0, Number(row.totalFee) - Number(row.paidAmount)), 0);
  const collected = feeRows.reduce((sum, row) => sum + Number(row.paidAmount), 0);
  const garageRevenue = garagePayments.map(row => ({ currency: row.currency, amount: (row._sum.amount ?? new Prisma.Decimal(0)).toFixed(2) }));
  const commissionRevenue = commissions.map(row => ({ currency: row.currency, amount: (row._sum.amount ?? new Prisma.Decimal(0)).toFixed(2) }));
  const recentOperations = [
    ...latestEnrollments.map(row => ({ id: `enrollment-${row.id}`, type: 'enrollment', description: `تسجيل ${row.customer.fullName}${row.student ? ` — ${row.student.studentNumber}` : ''}`, createdAt: row.createdAt.toISOString() })),
    ...latestGarageOrders.map(row => ({ id: `garage-${row.id}`, type: 'garage', description: `عملية كراج ${row.request.customer.fullName} — ${row.status}`, createdAt: row.createdAt.toISOString() })),
    ...latestBrokerageDeals.map(row => ({ id: `brokerage-${row.id}`, type: 'brokerage', description: `بيع مكتمل: ${row.listing.make} ${row.listing.model}`, createdAt: (row.completedAt ?? row.createdAt).toISOString() })),
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 10);
  res.json({
    academy: { activeStudents, enrollments, activeCourses, activeBatches, feesDue: round2(feesDue), collected: round2(collected) },
    garage: { serviceOperations: workshopOrders, revenueByCurrency: garageRevenue, expensesByCurrency: [] },
    brokerage: { activeListings, completedDeals, commissionsByCurrency: commissionRevenue },
    recentOperations,
  });
}));

router.get('/overview', requirePermission('reports:read'), asyncHandler(async (req, res) => {
  const query = z.object({ from: z.coerce.date().optional(), to: z.coerce.date().optional() }).parse(req.query);
  const to = query.to ?? new Date();
  const from = query.from ?? new Date(to.getTime() - 90 * 24 * 60 * 60 * 1000);
  if (from > to) throw new AppError(400, 'INVALID_DATE_RANGE');
  const [enrollments, payments, openEnrollments, activeStudents] = await Promise.all([
    prisma.enrollment.findMany({ where: { createdAt: { gte: from, lte: to } }, select: { course: true, totalFee: true, paidAmount: true, status: true, createdAt: true } }),
    prisma.payment.findMany({ where: { paidAt: { gte: from, lte: to } }, select: { amount: true, paidAt: true } }),
    prisma.enrollment.findMany({ where: { status: { not: 'CANCELLED' } }, select: { course: true, totalFee: true, paidAmount: true } }),
    prisma.student.count({ where: { status: { in: ['REGISTERED', 'ACTIVE'] }, enrollment: { status: 'ACTIVE' } } }),
  ]);
  const valid = enrollments.filter(row => row.status !== 'CANCELLED');
  const totalFees = valid.reduce((sum, row) => sum + Number(row.totalFee), 0);
  const collected = valid.reduce((sum, row) => sum + Number(row.paidAmount), 0);
  const outstanding = openEnrollments.reduce((sum, row) => sum + Math.max(0, Number(row.totalFee) - Number(row.paidAmount)), 0);
  const byCourse = (['MECHANICS', 'ELECTRICAL', 'DIAGNOSTICS', 'HYBRID'] as const).map(course => {
    const rows = valid.filter(row => row.course === course);
    const open = openEnrollments.filter(row => row.course === course);
    return { course, enrollments: rows.length, totalFees: round2(rows.reduce((sum, row) => sum + Number(row.totalFee), 0)), collected: round2(rows.reduce((sum, row) => sum + Number(row.paidAmount), 0)), outstanding: round2(open.reduce((sum, row) => sum + Math.max(0, Number(row.totalFee) - Number(row.paidAmount)), 0)) };
  });
  const lastMonth = new Date(to.getFullYear(), to.getMonth(), 1);
  let cursor = new Date(from.getFullYear(), from.getMonth(), 1);
  const earliest = new Date(lastMonth.getFullYear(), lastMonth.getMonth() - 11, 1);
  if (cursor < earliest) cursor = earliest;
  const buckets: Array<{ key: string; start: Date; end: Date }> = [];
  while (cursor <= lastMonth) { const start = new Date(cursor); const end = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1); buckets.push({ key: monthKey(cursor), start, end }); cursor = end; }
  const monthly = buckets.map(bucket => ({ month: bucket.key, enrollments: enrollments.filter(row => row.createdAt >= bucket.start && row.createdAt < bucket.end).length, revenue: round2(payments.filter(row => row.paidAt >= bucket.start && row.paidAt < bucket.end).reduce((sum, row) => sum + Number(row.amount), 0)) }));
  res.json({ range: { from: from.toISOString(), to: to.toISOString() }, summary: { newEnrollments: enrollments.length, activeStudents, revenue: round2(payments.reduce((sum, row) => sum + Number(row.amount), 0)), totalFees: round2(totalFees), collected: round2(collected), outstanding: round2(outstanding) }, byCourse, monthly });
}));

router.get('/business-lines', requirePermission('reports:read'), asyncHandler(async (req, res) => {
  const query = z.object({ from: z.coerce.date().optional(), to: z.coerce.date().optional() }).parse(req.query);
  const to = query.to ?? new Date(); const from = query.from ?? new Date(to.getTime() - 90 * 24 * 60 * 60 * 1000);
  if (from > to) throw new AppError(400, 'INVALID_DATE_RANGE');
  const range = { gte: from, lte: to };
  const [agreed, brokeragePayments, openAgreements, workOrders, deliveredOrders, workshopPayments, partsRequests, quotationCount] = await Promise.all([
    prisma.commissionAgreement.groupBy({ by: ['currency'], where: { agreedAt: range }, _sum: { amountDue: true } }),
    prisma.commissionPayment.groupBy({ by: ['currency'], where: { paidAt: range }, _sum: { amount: true } }),
    prisma.commissionAgreement.findMany({ select: { currency: true, amountDue: true, payments: { select: { amount: true } } } }),
    prisma.workshopWorkOrder.findMany({ where: { status: 'DELIVERED', deliveredAt: range, finalAmount: { not: null } }, select: { currency: true, finalAmount: true, payments: { select: { amount: true } } } }),
    prisma.workshopWorkOrder.findMany({ where: { status: 'DELIVERED', deliveredAt: { not: null }, finalAmount: { not: null } }, select: { currency: true, finalAmount: true, payments: { select: { amount: true } } } }),
    prisma.workshopPayment.groupBy({ by: ['currency'], where: { paidAt: range }, _sum: { amount: true } }),
    prisma.partsRequest.groupBy({ by: ['status'], where: { createdAt: range }, _count: { _all: true } }),
    prisma.partsQuotation.count({ where: { createdAt: range } }),
  ]);
  const sumsByCurrency = (rows: Array<{ currency: string; amount: Prisma.Decimal | null }>) => {
    const sums = new Map<string, Prisma.Decimal>();
    for (const row of rows) sums.set(row.currency, (sums.get(row.currency) ?? new Prisma.Decimal(0)).plus(row.amount ?? 0));
    return Array.from(sums, ([currency, amount]) => ({ currency, amount: amount.toFixed(2) }));
  };
  const agreementOutstanding = new Map<string, Prisma.Decimal>();
  for (const agreement of openAgreements) { const paid = agreement.payments.reduce((sum, row) => sum.plus(row.amount), new Prisma.Decimal(0)); const balance = Prisma.Decimal.max(new Prisma.Decimal(0), agreement.amountDue.minus(paid)); agreementOutstanding.set(agreement.currency, (agreementOutstanding.get(agreement.currency) ?? new Prisma.Decimal(0)).plus(balance)); }
  const workshopOutstanding = new Map<string, Prisma.Decimal>(); const invoices = new Map<string, Prisma.Decimal>();
  for (const order of workOrders) { const amount = order.finalAmount ?? new Prisma.Decimal(0); invoices.set(order.currency, (invoices.get(order.currency) ?? new Prisma.Decimal(0)).plus(amount)); }
  for (const order of deliveredOrders) { const amount = order.finalAmount ?? new Prisma.Decimal(0); const paid = order.payments.reduce((sum, row) => sum.plus(row.amount), new Prisma.Decimal(0)); workshopOutstanding.set(order.currency, (workshopOutstanding.get(order.currency) ?? new Prisma.Decimal(0)).plus(Prisma.Decimal.max(new Prisma.Decimal(0), amount.minus(paid)))); }
  res.json({ range: { from: from.toISOString(), to: to.toISOString() }, brokerage: { agreements: sumsByCurrency(agreed.map(row => ({ currency: row.currency, amount: row._sum.amountDue }))), collected: sumsByCurrency(brokeragePayments.map(row => ({ currency: row.currency, amount: row._sum.amount }))), outstanding: Array.from(agreementOutstanding, ([currency, amount]) => ({ currency, amount: amount.toFixed(2) })) }, workshop: { invoices: Array.from(invoices, ([currency, amount]) => ({ currency, amount: amount.toFixed(2) })), collected: sumsByCurrency(workshopPayments.map(row => ({ currency: row.currency, amount: row._sum.amount }))), outstanding: Array.from(workshopOutstanding, ([currency, amount]) => ({ currency, amount: amount.toFixed(2) })) }, parts: { requests: partsRequests.reduce((sum, row) => sum + row._count._all, 0), quotations: quotationCount, byStatus: partsRequests.map(row => ({ status: row.status, count: row._count._all })) } });
}));

export default router;
