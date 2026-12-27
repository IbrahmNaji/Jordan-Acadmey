import api from './client';
import type {
  CourseType,
  DecimalLike,
  Enrollment,
  EnrollmentStatus,
  Payment,
  PaymentMethod,
} from '../types';

export interface EnrollmentFilters {
  status?: EnrollmentStatus;
  course?: CourseType;
  courseId?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface EnrollmentSummary {
  active: number;
  total: number;
  totalFees: DecimalLike;
  collected: DecimalLike;
}

export interface EnrollmentsResponse {
  items: Enrollment[];
  total: number;
  page: number;
  pageSize: number;
  summary: EnrollmentSummary;
}

export interface CreateEnrollmentPayload {
  student: { fullName: string; phone: string; email?: string; city?: string };
  studentNumber?: string;
  course?: CourseType;
  courseId?: string;
  batchId?: string;
  totalFee: number;
  initialPayment?: { amount: number; method: PaymentMethod; reference?: string; note?: string };
  paymentPlan?: string;
  startDate?: string;
  endDate?: string;
  notes?: string;
}

export interface UpdateEnrollmentPayload {
  status?: EnrollmentStatus;
  totalFee?: number;
  paymentPlan?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  notes?: string | null;
}

export interface RecordPaymentPayload {
  amount: number;
  method: PaymentMethod;
  reference?: string;
  note?: string;
}

export async function fetchEnrollments(
  params: EnrollmentFilters = {},
): Promise<EnrollmentsResponse> {
  const { data } = await api.get<EnrollmentsResponse>('/enrollments', {
    params: {
      status: params.status || undefined,
      course: params.course || undefined,
      courseId: params.courseId || undefined,
      search: params.search?.trim() || undefined,
      page: params.page ?? 1,
      pageSize: params.pageSize ?? 25,
    },
  });
  return data;
}

export async function fetchRegisteredCourses(): Promise<Array<{ id: string; title: string; courseType: CourseType }>> {
  const { data } = await api.get<{ items: Array<{ id: string; title: string; courseType: CourseType }> }>('/enrollments/registered-courses');
  return data.items;
}

export async function fetchEnrollment(id: string): Promise<Enrollment> {
  const { data } = await api.get<Enrollment>(`/enrollments/${id}`);
  return data;
}

export async function createEnrollment(
  payload: CreateEnrollmentPayload,
): Promise<Enrollment> {
  const { data } = await api.post<Enrollment>('/enrollments', payload);
  return data;
}

export async function updateEnrollment(
  id: string,
  payload: UpdateEnrollmentPayload,
): Promise<Enrollment> {
  const { data } = await api.patch<Enrollment>(`/enrollments/${id}`, payload);
  return data;
}

export async function deleteEnrollment(id: string): Promise<void> {
  await api.delete(`/enrollments/${id}`);
}

export async function recordPayment(
  enrollmentId: string,
  payload: RecordPaymentPayload,
  idempotencyKey: string,
): Promise<Payment> {
  const { data } = await api.post<Payment>(
    `/enrollments/${enrollmentId}/payments`,
    payload,
    { headers: { 'Idempotency-Key': idempotencyKey } },
  );
  return data;
}
