import api from './client';
import type { Student, StudentStatus } from '../types';

export interface StudentsResult { items: Student[]; total: number; page: number; pageSize: number }
export async function fetchStudents(params: { search?: string; status?: StudentStatus; page?: number } = {}) {
  const { data } = await api.get<StudentsResult>('/students', { params: { ...params, pageSize: 30 } });
  return data;
}
export async function createStudent(payload: { enrollmentId: string; studentNumber: string }) {
  const { data } = await api.post<Student>('/students', payload);
  return data;
}
export async function updateStudent(id: string, payload: { status: StudentStatus }) {
  const { data } = await api.patch<Student>(`/students/${id}`, payload);
  return data;
}
