import { AccountingBusinessUnit, AccountType, Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';

const ACADEMY_ACCOUNTS: Array<{ code: string; name: string; type: AccountType }> = [
  { code: '1000', name: 'الصندوق النقدي', type: 'ASSET' },
  { code: '1010', name: 'تحصيل مصرفي', type: 'ASSET' },
  { code: '1020', name: 'تحصيل شام كاش', type: 'ASSET' },
  { code: '1030', name: 'وسائل تحصيل أخرى', type: 'ASSET' },
  { code: '1100', name: 'ذمم الطلاب المدينة', type: 'ASSET' },
  { code: '3000', name: 'حقوق الملكية والأرصدة الافتتاحية', type: 'EQUITY' },
  { code: '4000', name: 'إيرادات الرسوم الدراسية', type: 'REVENUE' },
  { code: '4010', name: 'إيرادات أخرى', type: 'REVENUE' },
  { code: '5000', name: 'المصروفات التشغيلية', type: 'EXPENSE' },
];

export async function ensureAcademyAccounts(tx: Prisma.TransactionClient) {
  const accounts = await Promise.all(
    ACADEMY_ACCOUNTS.map((account) =>
      tx.chartAccount.upsert({
        where: {
          businessUnit_code: {
            businessUnit: AccountingBusinessUnit.ACADEMY,
            code: account.code,
          },
        },
        create: { ...account, businessUnit: 'ACADEMY', isSystem: true },
        update: {},
      }),
    ),
  );
  return new Map(accounts.map((account) => [account.code, account]));
}

export async function postAcademyPayment(
  tx: Prisma.TransactionClient,
  args: {
    paymentId: string;
    method: 'CASH' | 'BANK_TRANSFER' | 'SHAM_CASH' | 'OTHER';
    amount: Prisma.Decimal;
    paidAt: Date;
    userId: string;
    studentName: string;
    enrollmentId: string;
    totalFee: Prisma.Decimal;
    paidBefore: Prisma.Decimal;
  },
) {
  const accounts = await ensureAcademyAccounts(tx);
  const feeEntry = await tx.journalEntry.findFirst({
    where: { businessUnit: 'ACADEMY', sourceType: { in: ['ENROLLMENT_FEE', 'ENROLLMENT_OPENING_RECEIVABLE'] }, sourceId: args.enrollmentId },
    select: { id: true },
  });
  if (!feeEntry) {
    // Older enrollments predate the ledger. Open only their unpaid balance so
    // the next receipt reduces receivables without making the account negative.
    const openingBalance = args.totalFee.minus(args.paidBefore);
    if (openingBalance.greaterThan(0)) {
      await tx.journalEntry.create({
        data: {
          businessUnit: 'ACADEMY', currency: 'SYP',
          description: `رصيد رسوم قائم عند بدء الدفتر — ${args.studentName}`,
          sourceType: 'ENROLLMENT_OPENING_RECEIVABLE', sourceId: args.enrollmentId,
          createdById: args.userId,
          lines: { create: [
            { accountId: accounts.get('1100')!.id, debit: openingBalance },
            { accountId: accounts.get('4000')!.id, credit: openingBalance },
          ] },
        },
      });
    }
  }
  const cashCode = {
    CASH: '1000',
    BANK_TRANSFER: '1010',
    SHAM_CASH: '1020',
    OTHER: '1030',
  }[args.method];

  return tx.journalEntry.create({
    data: {
      businessUnit: 'ACADEMY',
      currency: 'SYP',
      entryDate: args.paidAt,
      description: `قبض رسوم دراسية — ${args.studentName}`,
      sourceType: 'ACADEMY_PAYMENT',
      sourceId: args.paymentId,
      createdById: args.userId,
      lines: {
        create: [
          { accountId: accounts.get(cashCode)!.id, debit: args.amount },
          { accountId: accounts.get('1100')!.id, credit: args.amount },
        ],
      },
    },
    include: { lines: { include: { account: true } } },
  });
}

export async function postEnrollmentFee(
  tx: Prisma.TransactionClient,
  args: { enrollmentId: string; amount: Prisma.Decimal; userId: string },
) {
  const accounts = await ensureAcademyAccounts(tx);
  return tx.journalEntry.create({
    data: {
      businessUnit: 'ACADEMY', currency: 'SYP',
      description: 'إثبات رسوم تسجيل مستحقة على الطالب',
      sourceType: 'ENROLLMENT_FEE', sourceId: args.enrollmentId,
      createdById: args.userId,
      lines: { create: [
        { accountId: accounts.get('1100')!.id, debit: args.amount },
        { accountId: accounts.get('4000')!.id, credit: args.amount },
      ] },
    },
  });
}

export async function postEnrollmentFeeAdjustment(
  tx: Prisma.TransactionClient,
  args: { enrollmentId: string; difference: Prisma.Decimal; userId: string },
) {
  if (args.difference.isZero()) return;
  const existingReceivable = await tx.journalEntry.findFirst({
    where: { businessUnit: 'ACADEMY', sourceType: { in: ['ENROLLMENT_FEE', 'ENROLLMENT_OPENING_RECEIVABLE'] }, sourceId: args.enrollmentId },
    select: { id: true },
  });
  if (!existingReceivable) return;
  const accounts = await ensureAcademyAccounts(tx);
  const increase = args.difference.greaterThan(0);
  const amount = args.difference.abs();
  return tx.journalEntry.create({
    data: {
      businessUnit: 'ACADEMY', currency: 'SYP',
      description: 'تسوية رسوم تسجيل الطالب',
      sourceType: 'ENROLLMENT_FEE_ADJUSTMENT', sourceId: randomUUID(),
      createdById: args.userId,
      lines: { create: increase ? [
        { accountId: accounts.get('1100')!.id, debit: amount },
        { accountId: accounts.get('4000')!.id, credit: amount },
      ] : [
        { accountId: accounts.get('4000')!.id, debit: amount },
        { accountId: accounts.get('1100')!.id, credit: amount },
      ] },
    },
  });
}
