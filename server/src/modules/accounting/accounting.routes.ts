import { AccountingBusinessUnit, Prisma } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { asyncHandler } from '../../utils/asyncHandler';
import { authenticate, requirePermission } from '../../middleware/auth';
import { AppError } from '../../middleware/errorHandler';
import { ensureAcademyAccounts } from './accounting.service';
import { recordAudit, requestIp } from '../../utils/audit';

const router = Router();
router.use(authenticate);

const unitSchema = z.nativeEnum(AccountingBusinessUnit);
const entryInclude = {
  lines: { include: { account: { select: { id: true, code: true, name: true, type: true } } } },
  createdBy: { select: { id: true, fullName: true } },
} as const;

router.get('/accounts', requirePermission('accounting:read'), asyncHandler(async (_req, res) => {
  await prisma.$transaction((tx) => ensureAcademyAccounts(tx));
  const accounts = await prisma.chartAccount.findMany({
    where: { isActive: true },
    orderBy: [{ businessUnit: 'asc' }, { code: 'asc' }],
  });
  res.json(accounts);
}));

router.post('/accounts', requirePermission('accounting:write'), asyncHandler(async (req, res) => {
  const body = z.object({
    code: z.string().trim().min(2).max(24).regex(/^[A-Za-z0-9._-]+$/),
    name: z.string().trim().min(2).max(160),
    type: z.enum(['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE']),
    businessUnit: unitSchema,
    parentAccountId: z.string().uuid().optional(),
  }).strict().parse(req.body);
  if (body.parentAccountId) {
    const parent = await prisma.chartAccount.findUnique({ where: { id: body.parentAccountId } });
    if (!parent || parent.businessUnit !== body.businessUnit || parent.type !== body.type) {
      throw new AppError(400, 'INVALID_PARENT_ACCOUNT');
    }
  }
  const duplicate = await prisma.chartAccount.findUnique({ where: { businessUnit_code: { businessUnit: body.businessUnit, code: body.code } } });
  if (duplicate) throw new AppError(409, 'ACCOUNT_CODE_EXISTS');
  const account = await prisma.chartAccount.create({ data: body });
  await recordAudit({
    actor: req.user, action: 'accounting.account.create',
    entityType: 'ChartAccount', entityId: account.id,
    summary: `إضافة الحساب ${account.code} — ${account.name}`,
    metadata: { businessUnit: account.businessUnit, type: account.type },
    ip: requestIp(req),
  });
  res.status(201).json(account);
}));

router.get('/entries', requirePermission('accounting:read'), asyncHandler(async (req, res) => {
  const query = z.object({
    businessUnit: unitSchema.optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(50),
  }).parse(req.query);
  if (query.from && query.to && query.from > query.to) throw new AppError(400, 'INVALID_DATE_RANGE');
  const where: Prisma.JournalEntryWhereInput = {
    ...(query.businessUnit ? { businessUnit: query.businessUnit } : {}),
    ...(query.from || query.to ? { entryDate: { ...(query.from ? { gte: query.from } : {}), ...(query.to ? { lte: query.to } : {}) } } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.journalEntry.findMany({ where, include: entryInclude, orderBy: [{ entryDate: 'desc' }, { entryNumber: 'desc' }], skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
    prisma.journalEntry.count({ where }),
  ]);
  res.json({ items, total, page: query.page, pageSize: query.pageSize });
}));

router.get('/trial-balance', requirePermission('accounting:read'), asyncHandler(async (req, res) => {
  const query = z.object({ businessUnit: unitSchema.optional() }).parse(req.query);
  if (!query.businessUnit || query.businessUnit === 'ACADEMY') {
    await prisma.$transaction((tx) => ensureAcademyAccounts(tx));
  }
  const accounts = await prisma.chartAccount.findMany({
    where: { isActive: true, ...(query.businessUnit ? { businessUnit: query.businessUnit } : {}) },
    include: { lines: { where: { entry: query.businessUnit ? { businessUnit: query.businessUnit } : undefined }, select: { debit: true, credit: true } } },
    orderBy: [{ businessUnit: 'asc' }, { code: 'asc' }],
  });
  const rows = accounts.map((account) => {
    const debit = account.lines.reduce((sum, line) => sum.plus(line.debit), new Prisma.Decimal(0));
    const credit = account.lines.reduce((sum, line) => sum.plus(line.credit), new Prisma.Decimal(0));
    const debitNormal = account.type === 'ASSET' || account.type === 'EXPENSE';
    const balance = debitNormal ? debit.minus(credit) : credit.minus(debit);
    return { id: account.id, code: account.code, name: account.name, type: account.type, businessUnit: account.businessUnit, debit: debit.toFixed(2), credit: credit.toFixed(2), debitBalance: balance.greaterThan(0) && debitNormal || balance.lessThan(0) && !debitNormal ? balance.abs().toFixed(2) : '0.00', creditBalance: balance.lessThan(0) && debitNormal || balance.greaterThan(0) && !debitNormal ? balance.abs().toFixed(2) : '0.00' };
  });
  res.json({ rows, totals: { debit: rows.reduce((sum, row) => sum.plus(row.debitBalance), new Prisma.Decimal(0)).toFixed(2), credit: rows.reduce((sum, row) => sum.plus(row.creditBalance), new Prisma.Decimal(0)).toFixed(2) } });
}));

router.post('/entries/:id/reverse', requirePermission('accounting:write'), asyncHandler(async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) throw new AppError(404, 'JOURNAL_ENTRY_NOT_FOUND');
  const original = await prisma.journalEntry.findUnique({
    where: { id: id.data }, include: { lines: true },
  });
  if (!original) throw new AppError(404, 'JOURNAL_ENTRY_NOT_FOUND');
  if (original.sourceType === 'JOURNAL_REVERSAL') throw new AppError(400, 'CANNOT_REVERSE_REVERSAL');
  const existing = await prisma.journalEntry.findUnique({
    where: { sourceType_sourceId: { sourceType: 'JOURNAL_REVERSAL', sourceId: original.id } },
    include: entryInclude,
  });
  if (existing) { res.status(200).json(existing); return; }
  const reversal = await prisma.journalEntry.create({
    data: {
      businessUnit: original.businessUnit,
      currency: original.currency,
      description: `عكس القيد رقم ${original.entryNumber} — ${original.description}`,
      sourceType: 'JOURNAL_REVERSAL', sourceId: original.id,
      createdById: req.user!.id,
      lines: { create: original.lines.map((line) => ({
        accountId: line.accountId, debit: line.credit, credit: line.debit,
        memo: `عكس القيد ${original.entryNumber}`,
      })) },
    },
    include: entryInclude,
  });
  await recordAudit({
    actor: req.user, action: 'accounting.journal.reverse',
    entityType: 'JournalEntry', entityId: reversal.id,
    summary: `عكس القيد رقم ${original.entryNumber}`,
    metadata: { reversedEntryId: original.id, reversedEntryNumber: original.entryNumber },
    ip: requestIp(req),
  });
  res.status(201).json(reversal);
}));

const lineSchema = z.object({
  accountId: z.string().uuid(),
  debit: z.number().min(0).max(1_000_000_000).default(0),
  credit: z.number().min(0).max(1_000_000_000).default(0),
  memo: z.string().trim().max(250).optional(),
}).strict().refine((line) => (line.debit > 0) !== (line.credit > 0), { message: 'EXACTLY_ONE_SIDE_REQUIRED' });

router.post('/entries', requirePermission('accounting:write'), asyncHandler(async (req, res) => {
  const body = z.object({
    businessUnit: unitSchema,
    currency: z.literal('SYP').default('SYP'),
    entryDate: z.coerce.date().optional(),
    description: z.string().trim().min(3).max(500),
    lines: z.array(lineSchema).min(2).max(50),
  }).strict().parse(req.body);
  const debit = body.lines.reduce((sum, line) => sum.plus(line.debit), new Prisma.Decimal(0));
  const credit = body.lines.reduce((sum, line) => sum.plus(line.credit), new Prisma.Decimal(0));
  if (!debit.equals(credit)) throw new AppError(400, 'JOURNAL_NOT_BALANCED');
  const accountIds = [...new Set(body.lines.map((line) => line.accountId))];
  const accounts = await prisma.chartAccount.findMany({ where: { id: { in: accountIds }, isActive: true } });
  if (accounts.length !== accountIds.length) throw new AppError(400, 'ACCOUNT_NOT_FOUND_OR_INACTIVE');
  if (accounts.some((account) => account.businessUnit !== body.businessUnit)) throw new AppError(400, 'ACCOUNT_BUSINESS_UNIT_MISMATCH');
  const idempotencyKey = req.get('Idempotency-Key')?.trim();
  if (idempotencyKey && (idempotencyKey.length > 200 || idempotencyKey.length < 8)) throw new AppError(400, 'INVALID_IDEMPOTENCY_KEY');
  if (idempotencyKey) {
    const previous = await prisma.journalEntry.findUnique({ where: { idempotencyKey }, include: entryInclude });
    if (previous) { res.status(200).json(previous); return; }
  }
  const entry = await prisma.journalEntry.create({
    data: {
      businessUnit: body.businessUnit,
      currency: body.currency,
      entryDate: body.entryDate,
      description: body.description,
      idempotencyKey,
      createdById: req.user!.id,
      lines: { create: body.lines.map((line) => ({ accountId: line.accountId, debit: line.debit, credit: line.credit, memo: line.memo })) },
    },
    include: entryInclude,
  });
  await recordAudit({
    actor: req.user,
    action: 'accounting.journal.create',
    entityType: 'JournalEntry',
    entityId: entry.id,
    summary: `ترحيل قيد يومية رقم ${entry.entryNumber}`,
    metadata: { businessUnit: body.businessUnit, currency: body.currency, amount: debit.toFixed(2), lines: body.lines.length },
    ip: requestIp(req),
  });
  res.status(201).json(entry);
}));

export default router;
