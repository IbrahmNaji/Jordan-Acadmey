import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/errorHandler';

const PUBLIC_COURSE_SELECT = {
  slug: true,
  title: true,
  titleEnglish: true,
  shortTitle: true,
  courseType: true,
  courseTypes: true,
  tagline: true,
  summary: true,
  description: true,
  focus: true,
  format: true,
  note: true,
  image: true,
  imageAlt: true,
  gallery: true,
  videos: true,
  contentSections: true,
  faqs: true,
  location: true,
  duration: true,
  registrationOpen: true,
  featured: true,
  price: true,
  currency: true,
  deliveryMode: true,
} satisfies Prisma.CourseSelect;

const PUBLIC_INSTRUCTOR_COURSES = {
  where: { status: 'PUBLISHED' as const },
  select: { slug: true, title: true },
  orderBy: [{ sortOrder: 'asc' as const }, { createdAt: 'asc' as const }],
};



export class PublicService {
  async listCourses() {
    const items = await prisma.course.findMany({
      where: { status: 'PUBLISHED' },
      select: PUBLIC_COURSE_SELECT,
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
    return items;
  }

  async getCourse(slug: string) {
    const course = await prisma.course.findFirst({
      where: { slug, status: 'PUBLISHED' },
      select: {
        ...PUBLIC_COURSE_SELECT,
        instructor: {
          select: {
            id: true,
            fullName: true,
            specialty: true,
            bio: true,
            imageUrl: true,
            isActive: true,
            courses: PUBLIC_INSTRUCTOR_COURSES,
          },
        },
      },
    });
    if (!course) return null;
    const related = await prisma.course.findMany({
      where: { status: 'PUBLISHED', slug: { not: slug } },
      select: PUBLIC_COURSE_SELECT,
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      take: 3,
    });
    const { instructor, ...publicCourse } = course;
    return {
      ...publicCourse,
      instructor: instructor?.isActive
        ? {
            id: instructor.id,
            fullName: instructor.fullName,
            specialty: instructor.specialty,
            bio: instructor.bio,
            imageUrl: instructor.imageUrl,
            courses: instructor.courses,
          }
        : null,
      related,
    };
  }

  async listInstructors() {
    return prisma.instructor.findMany({
      where: {
        isActive: true,
      },
      select: {
        id: true,
        fullName: true,
        specialty: true,
        bio: true,
        imageUrl: true,
        courses: PUBLIC_INSTRUCTOR_COURSES,
      },
      orderBy: { fullName: 'asc' },
    });
  }

}
