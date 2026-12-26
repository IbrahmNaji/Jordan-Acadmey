import { prisma } from '../config/prisma';
import { AppError } from '../middleware/errorHandler';
import type { AuthUser } from '../middleware/auth';

export async function assertEnrollmentAccess(
  user: AuthUser,
  enrollmentId: string,
) {
  const enrollment = await prisma.enrollment.findFirst({
    where: {
      id: enrollmentId,
      ...(user.role === 'AGENT' ? { assignedToId: user.id } : {}),
    },
    include: { customer: { select: { id: true, fullName: true, phone: true, email: true } } },
  });
  if (!enrollment) throw new AppError(404, 'ENROLLMENT_NOT_FOUND');
  return enrollment;
}
