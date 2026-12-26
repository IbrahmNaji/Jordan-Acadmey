export type Role = 'ADMIN' | 'MANAGER' | 'AGENT';

export type CourseType = 'MECHANICS' | 'ELECTRICAL' | 'DIAGNOSTICS' | 'HYBRID';

export type EnrollmentStatus = 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
export type StudentStatus = 'REGISTERED' | 'ACTIVE' | 'GRADUATED' | 'WITHDRAWN' | 'SUSPENDED';

export type PaymentMethod =
  | 'CASH'
  | 'BANK_TRANSFER'
  | 'SHAM_CASH'
  | 'OTHER';

/** Prisma Decimal يُعاد من الـ API كنص عبر JSON */
export type DecimalLike = string | number;

export interface User {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  phone?: string | null;
  isActive?: boolean;
  lastLoginAt?: string | null;
}

export interface AuthResponse {
  user: User;
  accessToken: string;
  refreshToken: string;
}

export interface Payment {
  id: string;
  receiptNumber: number;
  enrollmentId: string;
  amount: DecimalLike;
  method: PaymentMethod;
  reference?: string | null;
  note?: string | null;
  paidAt: string;
  recordedById?: string | null;
  createdAt: string;
}

export interface Enrollment {
  id: string;
  customerId: string;
  assignedToId?: string | null;
  course: CourseType;
  courseId?: string | null;
  batchId?: string | null;
  totalFee: DecimalLike;
  paidAmount: DecimalLike;
  paymentPlan?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  status: EnrollmentStatus;
  notes?: string | null;
  createdAt: string;
  updatedAt: string;
  customer: {
    id: string;
    fullName: string;
    phone?: string | null;
    email?: string | null;
  };
  student?: { id: string; studentNumber: string; status: StudentStatus } | null;
  courseRef?: {
    id: string;
    title: string;
    shortTitle: string;
    slug: string;
  } | null;
  batch?: {
    id: string;
    code?: string | null;
    title?: string | null;
    startDate?: string | null;
    endDate?: string | null;
    status: BatchStatus;
  } | null;
  payments?: Payment[];
}

export interface Student {
  id: string;
  studentNumber: string;
  enrollmentId: string;
  status: StudentStatus;
  dateOfBirth?: string | null;
  address?: string | null;
  guardianName?: string | null;
  guardianPhone?: string | null;
  createdAt: string;
  updatedAt: string;
  enrollment: Enrollment & {
    customer: { id: string; fullName: string; phone?: string | null; email?: string | null };
    courseRef?: { title: string; shortTitle: string } | null;
    batch?: { code?: string | null; title?: string | null } | null;
  };
}

export interface DashboardStats {
  academy: { activeStudents: number; enrollments: number; activeCourses: number; activeBatches: number; feesDue: DecimalLike; collected: DecimalLike };
  garage: { serviceOperations: number; revenueByCurrency: Array<{ currency: string; amount: DecimalLike }>; expensesByCurrency: Array<{ currency: string; amount: DecimalLike }> };
  brokerage: { activeListings: number; completedDeals: number; commissionsByCurrency: Array<{ currency: string; amount: DecimalLike }> };
  recentOperations: Array<{ id: string; type: string; description: string; createdAt: string }>;
}

export interface ReportOverview {
  range: { from: string; to: string };
  summary: {
    newEnrollments: number;
    activeStudents: number;
    revenue: DecimalLike;
    totalFees: DecimalLike;
    collected: DecimalLike;
    outstanding: DecimalLike;
  };
  byCourse: Array<{
    course: CourseType;
    enrollments: number;
    totalFees: DecimalLike;
    collected: DecimalLike;
    outstanding: DecimalLike;
  }>;
  monthly: Array<{
    month: string;
    enrollments: number;
    revenue: DecimalLike;
  }>;
}

// ── الأكاديمية ──────────────────────────────────────────────

export type CourseStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
export type DeliveryMode = 'ONSITE' | 'ONLINE' | 'HYBRID';
export type BatchStatus =
  | 'PLANNED'
  | 'OPEN'
  | 'ONGOING'
  | 'COMPLETED'
  | 'CANCELLED';
export type AttendanceStatus = 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED';

export interface CourseCategory {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  sortOrder: number;
  isActive: boolean;
  _count?: { courses: number };
}

export interface Instructor {
  id: string;
  fullName: string;
  specialty?: string | null;
  bio?: string | null;
  phone?: string | null;
  email?: string | null;
  imageUrl?: string | null;
  isActive: boolean;
  _count?: { courses: number; batches: number };
}

export interface AcademyCourseSummary {
  id: string;
  slug: string;
  title: string;
  shortTitle: string;
  courseType: CourseType;
  courseTypes?: string[];
  titleEnglish?: string | null;
  tagline: string;
  summary: string;
  image?: string | null;
  imageAlt?: string | null;
  status: CourseStatus;
  featured: boolean;
  sortOrder: number;
  price?: DecimalLike | null;
  currency: string;
  deliveryMode: DeliveryMode;
  gallery?: string[];
  videos?: string[];
  contentSections?: Array<{ title: string; body: string; items: string[] }>;
  faqs?: Array<{ question: string; answer: string }>;
  location?: string | null;
  duration?: string | null;
  registrationOpen?: boolean;
  categoryId?: string | null;
  instructorId?: string | null;
  category?: { id: string; name: string } | null;
  instructor?: { id: string; fullName: string } | null;
  _count?: { batches: number; enrollments: number };
}

export interface AcademyCourse extends AcademyCourseSummary {
  description: string[];
  focus: string[];
  prerequisites: string[];
  format: string;
  note: string;
  categoryId?: string | null;
  instructorId?: string | null;
  batches?: AcademyBatch[];
}

export interface AcademyBatch {
  id: string;
  courseId: string;
  code?: string | null;
  title?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  capacity?: number | null;
  instructorId?: string | null;
  status: BatchStatus;
  deliveryMode?: DeliveryMode | null;
  notes?: string | null;
  enrolledCount: number;
  course?: {
    id: string;
    title: string;
    slug: string;
    courseType: CourseType;
    status: CourseStatus;
  } | null;
  instructor?: { id: string; fullName: string } | null;
}

export interface AttendanceStudent {
  id: string;
  status: EnrollmentStatus;
  customer: { id: string; fullName: string; phone: string | null };
  attendance: { status: AttendanceStatus; note?: string | null } | null;
}

export interface AttendanceSheet {
  batch: {
    id: string;
    code?: string | null;
    title?: string | null;
    status: BatchStatus;
    capacity?: number | null;
    startDate?: string | null;
    endDate?: string | null;
    course: { id: string; title: string; slug: string };
  };
  sessionDate: string;
  students: AttendanceStudent[];
}
