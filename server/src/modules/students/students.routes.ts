import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { authenticate, requirePermission } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';
import { asyncHandler } from '../../utils/asyncHandler';
import { recordAudit, requestIp } from '../../utils/audit';

const router = Router();
router.use(authenticate);

const statusSchema = z.enum(['REGISTERED', 'ACTIVE', 'GRADUATED', 'WITHDRAWN', 'SUSPENDED']);
const studentInclude = {
  enrollment: {
    include: {
      lead: { select: { id: true, fullName: true, phone: true, whatsapp: true, email: true } },
      courseRef: { select: { id: true, title: true, shortTitle: true } },
      batch: { select: { id: true, code: true, title: true, startDate: true, endDate: true } },
    },
  },
} as const;

router.get('/', requirePermission('students:read'), asyncHandler(async (req, res) => {
  const query = z.object({
    status: statusSchema.optional(),
    search: z.string().trim().min(1).max(120).optional(),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
  }).parse(req.query);
  const where: Prisma.StudentWhereInput = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.search ? { OR: [
      { studentNumber: { contains: query.search, mode: 'insensitive' } },
      { enrollment: { lead: { fullName: { contains: query.search, mode: 'insensitive' } } } },
      { enrollment: { lead: { phone: { contains: query.search } } } },
    ] } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.student.findMany({ where, include: studentInclude, orderBy: { createdAt: 'desc' }, skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
    prisma.student.count({ where }),
  ]);
  res.json({ items, total, page: query.page, pageSize: query.pageSize });
}));

router.get('/:id', requirePermission('students:read'), asyncHandler(async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) throw new AppError(404, 'STUDENT_NOT_FOUND');
  const student = await prisma.student.findUnique({ where: { id: id.data }, include: studentInclude });
  if (!student) throw new AppError(404, 'STUDENT_NOT_FOUND');
  res.json(student);
}));

router.post('/', requirePermission('students:write'), validate({ body: z.object({
  enrollmentId: z.string().uuid(),
  studentNumber: z.string().trim().min(3).max(32).regex(/^[A-Za-z0-9_-]+$/),
  status: statusSchema.default('REGISTERED'),
  dateOfBirth: z.coerce.date().optional(),
  address: z.string().trim().max(500).optional(),
  guardianName: z.string().trim().max(120).optional(),
  guardianPhone: z.string().trim().max(32).optional(),
}).strict() }), asyncHandler(async (req, res) => {
  const enrollment = await prisma.enrollment.findUnique({ where: { id: req.body.enrollmentId }, select: { id: true } });
  if (!enrollment) throw new AppError(404, 'ENROLLMENT_NOT_FOUND');
  const student = await prisma.student.create({ data: req.body, include: studentInclude });
  await recordAudit({ actor: req.user, action: 'student.create', entityType: 'Student', entityId: student.id, summary: 'إنشاء سجل طالب', metadata: { studentNumber: student.studentNumber, enrollmentId: student.enrollmentId }, ip: requestIp(req) });
  res.status(201).json(student);
}));

router.patch('/:id', requirePermission('students:write'), validate({ body: z.object({
  status: statusSchema.optional(),
  dateOfBirth: z.coerce.date().nullable().optional(),
  address: z.string().trim().max(500).nullable().optional(),
  guardianName: z.string().trim().max(120).nullable().optional(),
  guardianPhone: z.string().trim().max(32).nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'EMPTY_UPDATE') }), asyncHandler(async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) throw new AppError(404, 'STUDENT_NOT_FOUND');
  const existing = await prisma.student.findUnique({ where: { id: id.data }, select: { id: true } });
  if (!existing) throw new AppError(404, 'STUDENT_NOT_FOUND');
  const student = await prisma.student.update({ where: { id: id.data }, data: req.body, include: studentInclude });
  await recordAudit({ actor: req.user, action: 'student.update', entityType: 'Student', entityId: student.id, summary: 'تعديل سجل طالب', metadata: { fields: Object.keys(req.body) }, ip: requestIp(req) });
  res.json(student);
}));

export default router;
