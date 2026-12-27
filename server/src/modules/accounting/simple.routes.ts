import { GarageProductCategory, Prisma } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { authenticate, requirePermission } from '../../middleware/auth';
import { AppError } from '../../middleware/errorHandler';
import { asyncHandler } from '../../utils/asyncHandler';
import { recordAudit, requestIp } from '../../utils/audit';

const router = Router();
router.use(authenticate);

router.get('/academy', requirePermission('accounting:read'), asyncHandler(async (req, res) => {
  const q = z.object({ courseId: z.string().uuid().optional(), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(50) }).parse(req.query);
  const where: Prisma.EnrollmentWhereInput = { status: { not: 'CANCELLED' }, ...(q.courseId ? { courseId: q.courseId } : {}), ...(req.user!.role === 'AGENT' ? { assignedToId: req.user!.id } : {}) };
  const [rows, aggregate, total, byCourse] = await Promise.all([
    prisma.enrollment.findMany({ where, include: { customer: { select: { fullName: true, phone: true } }, student: { select: { studentNumber: true } }, courseRef: { select: { title: true, shortTitle: true, currency: true } }, batch: { select: { code: true, title: true } } }, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.enrollment.aggregate({ where, _sum: { totalFee: true, paidAmount: true }, _count: true }),
    prisma.enrollment.count({ where }),
    prisma.enrollment.groupBy({ by: ['courseId'], where, _sum: { totalFee: true, paidAmount: true }, _count: true }),
  ]);
  const courseIds = byCourse.map((group) => group.courseId).filter((id): id is string => Boolean(id));
  const courseCurrencies = courseIds.length ? await prisma.course.findMany({ where: { id: { in: courseIds } }, select: { id: true, currency: true } }) : [];
  const currencyForCourse = new Map(courseCurrencies.map((course) => [course.id, course.currency]));
  const totalsByCurrency = new Map<string, { count: number; fees: Prisma.Decimal; paid: Prisma.Decimal }>();
  for (const group of byCourse) {
    const currency = group.courseId ? (currencyForCourse.get(group.courseId) ?? 'SYP') : 'SYP';
    const current = totalsByCurrency.get(currency) ?? { count: 0, fees: new Prisma.Decimal(0), paid: new Prisma.Decimal(0) };
    current.count += group._count;
    current.fees = current.fees.plus(group._sum.totalFee ?? 0);
    current.paid = current.paid.plus(group._sum.paidAmount ?? 0);
    totalsByCurrency.set(currency, current);
  }
  const summaryByCurrency = Array.from(totalsByCurrency, ([currency, sums]) => ({ currency, count: sums.count, fees: sums.fees.toFixed(2), paid: sums.paid.toFixed(2), remaining: Prisma.Decimal.max(0, sums.fees.minus(sums.paid)).toFixed(2) }));
  res.json({ items: rows.map((row) => ({ ...row, remaining: Prisma.Decimal.max(0, row.totalFee.minus(row.paidAmount)).toFixed(2) })), total, page: q.page, pageSize: q.pageSize, summary: { count: aggregate._count }, summaryByCurrency });
}));

function dayRange(date: string) {
  const start = new Date(`${date}T00:00:00+03:00`);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { gte: start, lt: end };
}
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00+03:00`)), 'INVALID_DATE');

router.get('/garage', requirePermission('accounting:read'), asyncHandler(async (req, res) => {
  const { date } = z.object({ date: dateSchema }).parse(req.query);
  const range = dayRange(date);
  const [payments, expenses, sales, products, workOrders] = await Promise.all([
    prisma.workshopPayment.findMany({
      where: { paidAt: range },
      include: { workOrder: { select: { request: { select: { customer: { select: { fullName: true } }, vehicleMake: true, vehicleModel: true } } } } },
      orderBy: { paidAt: 'desc' },
    }),
    prisma.garageExpense.findMany({ where: { occurredAt: range }, orderBy: { occurredAt: 'desc' } }),
    prisma.garageSale.findMany({ where: { soldAt: range }, include: { lines: { include: { product: { select: { name: true, unit: true } } } } }, orderBy: { soldAt: 'desc' } }),
    prisma.garageProduct.findMany({ where: { isActive: true }, orderBy: [{ category: 'asc' }, { name: 'asc' }] }),
    prisma.workshopWorkOrder.findMany({ where: { status: 'DELIVERED', deliveredAt: range, finalAmount: { not: null } }, select: { finalAmount: true, currency: true } }),
  ]);
  const sum = (values: Array<{ amount: Prisma.Decimal }>) => values.reduce((total, row) => total.plus(row.amount), new Prisma.Decimal(0)).toFixed(2);
  const salesAmount = sales.reduce((total, row) => total.plus(row.totalAmount), new Prisma.Decimal(0));
  const productCost = sales.reduce((total, row) => total.plus(row.totalCost), new Prisma.Decimal(0));
  const expensesTotal = expenses.reduce((total, row) => total.plus(row.amount), new Prisma.Decimal(0));
  const serviceIncome = new Prisma.Decimal(sum(payments.filter((payment) => payment.currency === 'SYP')));
  const serviceInvoices = workOrders.filter((order) => order.currency === 'SYP').reduce((total, order) => total.plus(order.finalAmount ?? 0), new Prisma.Decimal(0));
  res.json({ date, servicePayments: payments, expenses, sales, products, summary: { serviceOperations: workOrders.length, serviceInvoices: serviceInvoices.toFixed(2), serviceIncome: serviceIncome.toFixed(2), expenses: expensesTotal.toFixed(2), productsRevenue: salesAmount.toFixed(2), productsCost: productCost.toFixed(2), productsProfit: salesAmount.minus(productCost).toFixed(2), net: serviceIncome.plus(salesAmount.minus(productCost)).minus(expensesTotal).toFixed(2) } });
}));

router.post('/garage/expenses', requirePermission('workshop:finance'), asyncHandler(async (req, res) => {
  const body = z.object({ category: z.string().trim().min(2).max(80), description: z.string().trim().min(2).max(300), amount: z.number().positive().max(1_000_000_000), occurredAt: z.coerce.date().optional() }).strict().parse(req.body);
  const expense = await prisma.garageExpense.create({ data: { ...body, createdById: req.user!.id } });
  await recordAudit({ actor: req.user, action: 'garage.expense.create', entityType: 'GarageExpense', entityId: expense.id, summary: `تسجيل مصروف كراج: ${expense.description}`, metadata: { amount: expense.amount.toString(), category: expense.category }, ip: requestIp(req) });
  res.status(201).json(expense);
}));

router.post('/garage/products', requirePermission('workshop:finance'), asyncHandler(async (req, res) => {
  const body = z.object({ name: z.string().trim().min(2).max(160), category: z.nativeEnum(GarageProductCategory), unit: z.string().trim().min(1).max(30).default('قطعة'), quantity: z.number().min(0).max(1_000_000), unitCost: z.number().min(0).max(1_000_000_000), salePrice: z.number().positive().max(1_000_000_000) }).strict().parse(req.body);
  const product = await prisma.$transaction(async (tx) => {
    const item = await tx.garageProduct.create({ data: { name: body.name, category: body.category, unit: body.unit, quantityOnHand: body.quantity, averageUnitCost: body.unitCost, salePrice: body.salePrice, createdById: req.user!.id } });
    if (body.quantity > 0) await tx.garageStockMovement.create({ data: { productId: item.id, quantity: body.quantity, unitCost: body.unitCost, totalCost: new Prisma.Decimal(body.quantity).mul(body.unitCost), createdById: req.user!.id } });
    return item;
  });
  res.status(201).json(product);
}));

router.post('/garage/products/:id/restock', requirePermission('workshop:finance'), asyncHandler(async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const body = z.object({ quantity: z.number().positive().max(1_000_000), unitCost: z.number().min(0).max(1_000_000_000) }).strict().parse(req.body);
  const product = await prisma.$transaction(async (tx) => {
    const current = await tx.garageProduct.findUnique({ where: { id } });
    if (!current) throw new AppError(404, 'GARAGE_PRODUCT_NOT_FOUND');
    const quantity = new Prisma.Decimal(body.quantity); const cost = new Prisma.Decimal(body.unitCost);
    const nextQuantity = current.quantityOnHand.plus(quantity);
    const nextCost = current.quantityOnHand.mul(current.averageUnitCost).plus(quantity.mul(cost)).div(nextQuantity);
    await tx.garageStockMovement.create({ data: { productId: id, quantity, unitCost: cost, totalCost: quantity.mul(cost), createdById: req.user!.id } });
    return tx.garageProduct.update({ where: { id }, data: { quantityOnHand: nextQuantity, averageUnitCost: nextCost } });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  res.json(product);
}));

router.post('/garage/sales', requirePermission('workshop:finance'), asyncHandler(async (req, res) => {
  const body = z.object({ lines: z.array(z.object({ productId: z.string().uuid(), quantity: z.number().positive().max(1_000_000), unitPrice: z.number().positive().max(1_000_000_000).optional() }).strict()).min(1).max(50) }).strict().parse(req.body);
  const sale = await prisma.$transaction(async (tx) => {
    const lines: Array<{ productId: string; quantity: Prisma.Decimal; unitPrice: Prisma.Decimal; unitCost: Prisma.Decimal; total: Prisma.Decimal; profit: Prisma.Decimal }> = [];
    for (const requested of body.lines) {
      const product = await tx.garageProduct.findUnique({ where: { id: requested.productId } });
      const quantity = new Prisma.Decimal(requested.quantity);
      if (!product || !product.isActive) throw new AppError(404, 'GARAGE_PRODUCT_NOT_FOUND');
      if (product.quantityOnHand.lessThan(quantity)) throw new AppError(409, 'GARAGE_STOCK_INSUFFICIENT');
      const unitPrice = requested.unitPrice === undefined ? product.salePrice : new Prisma.Decimal(requested.unitPrice);
      const total = quantity.mul(unitPrice); const cost = quantity.mul(product.averageUnitCost);
      const updated = await tx.garageProduct.updateMany({ where: { id: product.id, quantityOnHand: { gte: quantity } }, data: { quantityOnHand: { decrement: quantity } } });
      if (updated.count !== 1) throw new AppError(409, 'GARAGE_STOCK_INSUFFICIENT');
      lines.push({ productId: product.id, quantity, unitPrice, unitCost: product.averageUnitCost, total, profit: total.minus(cost) });
    }
    const totalAmount = lines.reduce((sum, line) => sum.plus(line.total), new Prisma.Decimal(0));
    const totalCost = lines.reduce((sum, line) => sum.plus(line.quantity.mul(line.unitCost)), new Prisma.Decimal(0));
    return tx.garageSale.create({ data: { totalAmount, totalCost, createdById: req.user!.id, lines: { create: lines } }, include: { lines: { include: { product: { select: { name: true, unit: true } } } } } });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  await recordAudit({ actor: req.user, action: 'garage.sale.create', entityType: 'GarageSale', entityId: sale.id, summary: 'تسجيل مبيعات قطع وزيوت', metadata: { amount: sale.totalAmount.toString(), cost: sale.totalCost.toString() }, ip: requestIp(req) });
  res.status(201).json(sale);
}));

export default router;
