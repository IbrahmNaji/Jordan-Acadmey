import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { authenticate, authorize, requirePermission } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { assertEnrollmentAccess } from '../../utils/access';
import { recordAudit, requestIp } from '../../utils/audit';
import { notifyRoles } from '../../utils/notifications';
import { createCustomerForPerson } from '../../utils/customer';
import {
  postAcademyPayment,
  postEnrollmentFee,
  postEnrollmentFeeAdjustment,
} from '../accounting/accounting.service';

const router = Router();
router.use(authenticate);

const courseEnum = z.enum(['MECHANICS', 'ELECTRICAL', 'DIAGNOSTICS', 'HYBRID']);
const statusEnum = z.enum(['ACTIVE', 'COMPLETED', 'CANCELLED']);
const paymentMethodEnum = z.enum([
  'CASH',
  'BANK_TRANSFER',
  'SHAM_CASH',
  'OTHER',
]);

const COURSE_LABEL: Record<z.infer<typeof courseEnum>, string> = {
  MECHANICS: 'ميكانيكا',
  ELECTRICAL: 'كهرباء',
  DIAGNOSTICS: 'تشخيص أعطال',
  HYBRID: 'هايبرد',
};

const MONEY_MAX = 1_000_000_000;

const DETAIL_INCLUDE = {
  customer: { select: { id: true, fullName: true, phone: true, email: true } },
  student: { select: { id: true, studentNumber: true, status: true } },
  courseRef: {
    select: { id: true, title: true, shortTitle: true, slug: true },
  },
  batch: {
    select: {
      id: true,
      code: true,
      title: true,
      startDate: true,
      endDate: true,
      status: true,
    },
  },
  payments: { orderBy: { paidAt: 'desc' as const } },
};

function enrollmentId(raw: unknown) {
  const parsed = z.string().uuid().safeParse(raw);
  if (!parsed.success) throw new AppError(404, 'ENROLLMENT_NOT_FOUND');
  return parsed.data;
}

const createEnrollmentBody = z.object({
  student: z.object({
    fullName: z.string().trim().min(2).max(120),
    phone: z.string().trim().min(6).max(32),
    email: z.string().trim().email().max(254).optional(),
    city: z.string().trim().max(80).optional(),
  }).strict(),
  studentNumber: z.string().trim().min(3).max(32).regex(/^[A-Za-z0-9_-]+$/).optional(),
  course: courseEnum.optional(),
  courseId: z.string().uuid().optional(),
  batchId: z.string().uuid().optional(),
  totalFee: z.number().positive().max(MONEY_MAX).optional(),
  initialPayment: z.object({
    amount: z.number().positive().max(MONEY_MAX),
    method: paymentMethodEnum,
    reference: z.string().trim().max(120).optional(),
    note: z.string().trim().max(500).optional(),
  }).strict().optional(),
  paymentPlan: z.string().trim().max(120).optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
  notes: z.string().trim().max(2000).optional(),
}).strict().refine(
  (value) => Boolean(value.course || value.courseId || value.batchId),
  { message: 'COURSE_REQUIRED', path: ['courseId'] },
);

router.post(
  '/',
  requirePermission('enrollments:write'),
  validate({ body: createEnrollmentBody }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createEnrollmentBody>;

    let courseId: string | null = null;
    let batchId: string | null = null;
    let courseType: z.infer<typeof courseEnum>;
    let courseTitle: string | undefined;
    let coursePrice: Prisma.Decimal | null = null;
    let batchStart: Date | null = null;
    let batchEnd: Date | null = null;

    if (body.batchId) {
      const batch = await prisma.courseBatch.findUnique({
        where: { id: body.batchId },
        select: {
          id: true,
          courseId: true,
          status: true,
          capacity: true,
          startDate: true,
          endDate: true,
          course: {
            select: {
              id: true,
              title: true,
              courseType: true,
              status: true,
              price: true,
            },
          },
        },
      });
      if (!batch) throw new AppError(404, 'BATCH_NOT_FOUND');
      if (batch.status !== 'OPEN') throw new AppError(409, 'BATCH_NOT_OPEN');
      if (batch.course.status !== 'PUBLISHED') {
        throw new AppError(409, 'COURSE_NOT_AVAILABLE');
      }
      if (body.courseId && body.courseId !== batch.courseId) {
        throw new AppError(400, 'COURSE_BATCH_MISMATCH');
      }
      if (body.course && body.course !== batch.course.courseType) {
        throw new AppError(400, 'COURSE_BATCH_MISMATCH');
      }
      if (batch.capacity !== null) {
        const active = await prisma.enrollment.count({
          where: { batchId: batch.id, status: { not: 'CANCELLED' } },
        });
        if (active >= batch.capacity) throw new AppError(409, 'BATCH_FULL');
      }
      courseId = batch.courseId;
      batchId = batch.id;
      courseType = batch.course.courseType;
      courseTitle = batch.course.title;
      coursePrice = batch.course.price;
      batchStart = batch.startDate;
      batchEnd = batch.endDate;
    } else if (body.courseId) {
      const course = await prisma.course.findUnique({
        where: { id: body.courseId },
        select: {
          id: true,
          title: true,
          courseType: true,
          status: true,
          price: true,
        },
      });
      if (!course || course.status !== 'PUBLISHED') {
        throw new AppError(409, 'COURSE_NOT_AVAILABLE');
      }
      if (body.course && body.course !== course.courseType) {
        throw new AppError(400, 'COURSE_TYPE_MISMATCH');
      }
      courseId = course.id;
      courseType = course.courseType;
      courseTitle = course.title;
      coursePrice = course.price;
    } else {
      const course = await prisma.course.findFirst({
        where: { courseType: body.course!, status: 'PUBLISHED' },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        select: { id: true, title: true, courseType: true, price: true },
      });
      if (!course) throw new AppError(409, 'COURSE_NOT_AVAILABLE');
      courseId = course.id;
      courseType = course.courseType;
      courseTitle = course.title;
      coursePrice = course.price;
    }

    const totalFee =
      body.totalFee ?? (coursePrice ? Number(coursePrice) : null);
    if (totalFee === null) throw new AppError(400, 'TOTAL_FEE_REQUIRED');

    const startDate = body.startDate ?? batchStart ?? undefined;
    const endDate = body.endDate ?? batchEnd ?? undefined;
    if (startDate && endDate && startDate > endDate) {
      throw new AppError(400, 'INVALID_DATE_RANGE');
    }

    const courseLabel = courseTitle ?? COURSE_LABEL[courseType];
    if (body.initialPayment && body.initialPayment.amount > totalFee) {
      throw new AppError(400, 'PAYMENT_EXCEEDS_REMAINING');
    }
    const studentNumber = body.studentNumber ?? `JTA-${new Date().getFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`;

    const enrollment = await prisma.$transaction(async (tx) => {
      if (batchId) {
        // Row lock keeps concurrent enrollments from overselling capacity.
        await tx.$executeRaw`SELECT id FROM "CourseBatch" WHERE id = ${batchId} FOR UPDATE`;
        const locked = await tx.courseBatch.findUnique({
          where: { id: batchId },
          select: { status: true, capacity: true },
        });
        if (!locked || locked.status !== 'OPEN') {
          throw new AppError(409, 'BATCH_NOT_OPEN');
        }
        if (locked.capacity !== null) {
          const active = await tx.enrollment.count({
            where: { batchId, status: { not: 'CANCELLED' } },
          });
          if (active >= locked.capacity) {
            throw new AppError(409, 'BATCH_FULL');
          }
        }
      }

      const customer = await createCustomerForPerson(body.student, tx);
      const created = await tx.enrollment.create({
        data: {
          customerId: customer.id,
          assignedToId: req.user!.role === 'AGENT' ? req.user!.id : undefined,
          course: courseType,
          courseId,
          batchId,
          totalFee,
          paymentPlan: body.paymentPlan,
          startDate,
          endDate,
          notes: body.notes,
        },
      });
      await tx.student.create({
        data: { enrollmentId: created.id, studentNumber },
      });
      await postEnrollmentFee(tx, {
        enrollmentId: created.id,
        amount: new Prisma.Decimal(totalFee),
        userId: req.user!.id,
      });
      if (body.initialPayment) {
        const payment = await tx.payment.create({
          data: {
            enrollmentId: created.id,
            amount: body.initialPayment.amount,
            method: body.initialPayment.method,
            reference: body.initialPayment.reference,
            note: body.initialPayment.note,
            recordedById: req.user!.id,
          },
        });
        await tx.enrollment.update({
          where: { id: created.id },
          data: { paidAmount: payment.amount },
        });
        await postAcademyPayment(tx, {
          paymentId: payment.id,
          method: payment.method,
          amount: payment.amount,
          paidAt: payment.paidAt,
          userId: req.user!.id,
          studentName: customer.fullName,
          enrollmentId: created.id,
          totalFee: new Prisma.Decimal(totalFee),
          paidBefore: new Prisma.Decimal(0),
        });
      }
      return tx.enrollment.findUniqueOrThrow({ where: { id: created.id }, include: DETAIL_INCLUDE });
    });

    await recordAudit({
      actor: req.user,
      action: 'enrollment.create',
      entityType: 'Enrollment',
      entityId: enrollment.id,
      summary: `تسجيل جديد في دورة ${courseLabel}`,
      metadata: { studentNumber, course: courseType, courseId, batchId, totalFee, initialPayment: body.initialPayment?.amount ?? 0 },
      ip: requestIp(req),
    });
    await notifyRoles(['ADMIN', 'MANAGER'], {
      type: 'ENROLLMENT_CREATED',
      title: 'تسجيل جديد في دورة',
      body: `${enrollment.customer.fullName} — ${courseLabel}`,
      link: '/admin/enrollments',
      entityType: 'Enrollment',
      entityId: enrollment.id,
      dedupeKey: `enrollment-created-${enrollment.id}`,
    });

    res.status(201).json(enrollment);
  })
);

router.get(
  '/',
  requirePermission('enrollments:read'),
  asyncHandler(async (req, res) => {
    const query = z
      .object({
        status: statusEnum.optional(),
        course: courseEnum.optional(),
        courseId: z.string().uuid().optional(),
        search: z.string().trim().min(1).max(120).optional(),
        page: z.coerce.number().int().min(1).max(10_000).default(1),
        pageSize: z.coerce.number().int().min(1).max(100).default(25),
      })
      .parse(req.query);

    const enrollmentFilter: Prisma.EnrollmentWhereInput = {};
    if (req.user!.role === 'AGENT') {
      enrollmentFilter.assignedToId = req.user!.id;
    }
    if (query.search) {
      enrollmentFilter.customer = { OR: [
        { fullName: { contains: query.search, mode: 'insensitive' } },
        { phone: { contains: query.search } },
        { email: { contains: query.search, mode: 'insensitive' } },
      ] };
    }

    const where: Prisma.EnrollmentWhereInput = {
      ...enrollmentFilter,
      ...(query.status && { status: query.status }),
      ...(query.course && { course: query.course }),
      ...(query.courseId && { courseId: query.courseId }),
    };

    const summaryWhere: Prisma.EnrollmentWhereInput = {
      ...where,
      status: query.status === 'CANCELLED' ? 'CANCELLED' : { not: 'CANCELLED' },
    };

    const activeWhere: Prisma.EnrollmentWhereInput = {
      ...summaryWhere,
      status: 'ACTIVE',
    };

    const [items, total, summary, active] = await Promise.all([
      prisma.enrollment.findMany({
        where,
        include: DETAIL_INCLUDE,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      prisma.enrollment.count({ where }),
      prisma.enrollment.aggregate({
        where: summaryWhere,
        _sum: { totalFee: true, paidAmount: true },
        _count: true,
      }),
      prisma.enrollment.count({ where: activeWhere }),
    ]);

    res.json({
      items,
      total,
      page: query.page,
      pageSize: query.pageSize,
      summary: {
        active,
        total: summary._count,
        totalFees: summary._sum.totalFee ?? 0,
        collected: summary._sum.paidAmount ?? 0,
      },
    });
  })
);

router.get(
  '/registered-courses',
  requirePermission('enrollments:read'),
  asyncHandler(async (req, res) => {
    const items = await prisma.course.findMany({
      where: {
        enrollments: {
          some: {
            status: { not: 'CANCELLED' },
            ...(req.user!.role === 'AGENT' ? { assignedToId: req.user!.id } : {}),
          },
        },
      },
      select: { id: true, title: true, courseType: true },
      orderBy: [{ sortOrder: 'asc' }, { title: 'asc' }],
    });
    res.json({ items });
  }),
);

router.delete(
  '/:id',
  authorize('ADMIN'),
  asyncHandler(async (req, res) => {
    const id = enrollmentId(req.params.id);
    const enrollment = await prisma.enrollment.findUnique({
      where: { id },
      include: { student: { select: { id: true, studentNumber: true } } },
    });
    if (!enrollment) throw new AppError(404, 'ENROLLMENT_NOT_FOUND');

    await prisma.$transaction(async (tx) => {
      if (enrollment.student) {
        await tx.student.delete({ where: { id: enrollment.student.id } });
      }
      await tx.enrollment.delete({ where: { id } });
    });
    await recordAudit({
      actor: req.user,
      action: 'enrollment.delete',
      entityType: 'Enrollment',
      entityId: id,
      summary: `حذف تسجيل الطالب ${enrollment.student?.studentNumber ?? enrollment.customerId}`,
      metadata: { studentNumber: enrollment.student?.studentNumber ?? null, courseId: enrollment.courseId },
      ip: requestIp(req),
    });
    res.status(204).send();
  }),
);

router.get(
  '/:id',
  requirePermission('enrollments:read'),
  asyncHandler(async (req, res) => {
    const enrollment = await assertEnrollmentAccess(
      req.user!,
      enrollmentId(req.params.id),
    );
    res.json(enrollment);
  })
);

router.patch(
  '/:id',
  requirePermission('enrollments:manage'),
  validate({
    body: z
      .object({
        status: statusEnum.optional(),
        totalFee: z.number().positive().max(MONEY_MAX).optional(),
        paymentPlan: z.string().trim().max(120).nullable().optional(),
        startDate: z.coerce.date().nullable().optional(),
        endDate: z.coerce.date().nullable().optional(),
        notes: z.string().trim().max(2000).nullable().optional(),
      })
      .strict(),
  }),
  asyncHandler(async (req, res) => {
    const id = enrollmentId(req.params.id);
    const enrollment = await prisma.enrollment.findUnique({ where: { id } });
    if (!enrollment) throw new AppError(404, 'ENROLLMENT_NOT_FOUND');

    const body = req.body as {
      status?: z.infer<typeof statusEnum>;
      totalFee?: number;
      paymentPlan?: string | null;
      startDate?: Date | null;
      endDate?: Date | null;
      notes?: string | null;
    };

    const nextStart =
      body.startDate !== undefined ? body.startDate : enrollment.startDate;
    const nextEnd =
      body.endDate !== undefined ? body.endDate : enrollment.endDate;
    if (nextStart && nextEnd && nextStart > nextEnd) {
      throw new AppError(400, 'INVALID_DATE_RANGE');
    }

    const data: Prisma.EnrollmentUpdateInput = {};
    if (body.status !== undefined) data.status = body.status;
    if (body.totalFee !== undefined) {
      const totalFee = new Prisma.Decimal(body.totalFee);
      if (totalFee.lessThan(enrollment.paidAmount)) {
        throw new AppError(400, 'FEE_BELOW_PAID');
      }
      data.totalFee = totalFee;
    }
    if (body.paymentPlan !== undefined) data.paymentPlan = body.paymentPlan;
    if (body.startDate !== undefined) data.startDate = body.startDate;
    if (body.endDate !== undefined) data.endDate = body.endDate;
    if (body.notes !== undefined) data.notes = body.notes;

    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.enrollment.update({
        where: { id },
        data,
        include: DETAIL_INCLUDE,
      });
      if (body.totalFee !== undefined) {
        await postEnrollmentFeeAdjustment(tx, {
          enrollmentId: id,
          difference: new Prisma.Decimal(body.totalFee).minus(enrollment.totalFee),
          userId: req.user!.id,
        });
      }
      return saved;
    });
    await recordAudit({
      actor: req.user,
      action: 'enrollment.update',
      entityType: 'Enrollment',
      entityId: id,
      summary: 'تعديل بيانات التسجيل',
      metadata: {
        fields: Object.keys(body),
        status: body.status ?? null,
        totalFee: body.totalFee ?? null,
      },
      ip: requestIp(req),
    });
    res.json(updated);
  })
);

router.post(
  '/:id/payments',
  requirePermission('payments:write'),
  validate({
    body: z
      .object({
        amount: z.number().positive().max(MONEY_MAX),
        method: paymentMethodEnum,
        reference: z.string().trim().max(120).optional(),
        note: z.string().trim().max(500).optional(),
      })
      .strict(),
  }),
  asyncHandler(async (req, res) => {
    const enrollment = await assertEnrollmentAccess(
      req.user!,
      enrollmentId(req.params.id),
    );
    const idempotencyKey = req.get('Idempotency-Key')?.trim();
    if (idempotencyKey && (idempotencyKey.length < 8 || idempotencyKey.length > 200)) {
      throw new AppError(400, 'INVALID_IDEMPOTENCY_KEY');
    }
    if (idempotencyKey) {
      const previous = await prisma.payment.findUnique({ where: { idempotencyKey } });
      if (previous) {
        if (previous.enrollmentId !== enrollment.id) throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED');
        res.status(200).json(previous);
        return;
      }
    }
    if (enrollment.status === 'CANCELLED') {
      throw new AppError(400, 'ENROLLMENT_CANCELLED');
    }

    const amount = new Prisma.Decimal(req.body.amount);
    const remaining = enrollment.totalFee.minus(enrollment.paidAmount);
    if (amount.greaterThan(remaining)) {
      throw new AppError(400, 'PAYMENT_EXCEEDS_REMAINING');
    }

    const payment = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT id FROM "Enrollment" WHERE id = ${enrollment.id} FOR UPDATE`;
      const current = await tx.enrollment.findUnique({
        where: { id: enrollment.id },
        select: { totalFee: true, paidAmount: true, status: true },
      });
      if (!current || current.status === 'CANCELLED') {
        throw new AppError(409, 'ENROLLMENT_NOT_PAYABLE');
      }
      if (amount.greaterThan(current.totalFee.minus(current.paidAmount))) {
        throw new AppError(400, 'PAYMENT_EXCEEDS_REMAINING');
      }
      const created = await tx.payment.create({
        data: {
          enrollmentId: enrollment.id,
          idempotencyKey,
          amount,
          method: req.body.method,
          reference: req.body.reference,
          note: req.body.note,
          recordedById: req.user!.id,
        },
      });
      await tx.enrollment.update({
        where: { id: enrollment.id },
        data: { paidAmount: { increment: amount } },
      });
      await postAcademyPayment(tx, {
        paymentId: created.id,
        method: req.body.method,
        amount,
        paidAt: created.paidAt,
        userId: req.user!.id,
        studentName: enrollment.customer.fullName,
        enrollmentId: enrollment.id,
        totalFee: current.totalFee,
        paidBefore: current.paidAmount,
      });
      return created;
    });

    await recordAudit({
      actor: req.user,
      action: 'payment.create',
      entityType: 'Payment',
      entityId: payment.id,
      summary: 'تسجيل دفعة',
      metadata: {
        enrollmentId: enrollment.id,
        amount: amount.toString(),
        method: req.body.method,
      },
      ip: requestIp(req),
    });
    await notifyRoles(['ADMIN', 'MANAGER'], {
      type: 'PAYMENT_RECORDED',
      title: 'تم تسجيل دفعة',
      body: `${enrollment.customer.fullName} — ${amount.toString()}`,
      link: '/admin/enrollments',
      entityType: 'Payment',
      entityId: payment.id,
      dedupeKey: `payment-created-${payment.id}`,
    });

    res.status(201).json(payment);
  })
);

export default router;
