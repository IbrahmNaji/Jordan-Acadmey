import type { CourseType } from './index';

export interface PublicCourse {
  slug: string;
  title: string;
  shortTitle: string;
  courseType: CourseType;
  courseTypes?: string[];
  titleEnglish?: string | null;
  tagline: string;
  summary: string;
  description: string[];
  focus: string[];
  format: string;
  note: string;
  image: string;
  imageAlt: string;
  featured: boolean;
  price?: string | number | null;
  currency?: string;
  deliveryMode?: 'ONSITE' | 'ONLINE' | 'HYBRID';
  gallery?: string[];
  videos?: string[];
  contentSections?: Array<{ title: string; body: string; items: string[] }>;
  faqs?: Array<{ question: string; answer: string }>;
  location?: string | null;
  duration?: string | null;
  registrationOpen?: boolean;
}

export interface PublicInstructor {
  id: string;
  fullName: string;
  specialty: string | null;
  bio: string | null;
  imageUrl: string | null;
  courses: Array<{ slug: string; title: string }>;
}

export interface PublicCourseDetail extends PublicCourse {
  instructor: PublicInstructor | null;
  related: PublicCourse[];
}
