import { useQuery } from '@tanstack/react-query';
import {
  fetchPublicCourse,
  fetchPublicCourses,
  fetchPublicInstructors,
} from '../api/public';

export const publicKeys = {
  courses: ['public', 'courses'] as const,
  course: (slug: string) => ['public', 'course', slug] as const,
};

export function usePublicCourses() {
  return useQuery({
    queryKey: publicKeys.courses,
    queryFn: fetchPublicCourses,
    staleTime: 5 * 60_000,
  });
}

export function usePublicInstructors() {
  return useQuery({
    queryKey: ['public', 'instructors'],
    queryFn: fetchPublicInstructors,
    staleTime: 5 * 60_000,
  });
}

export function usePublicCourse(slug: string | undefined) {
  return useQuery({
    queryKey: publicKeys.course(slug ?? ''),
    queryFn: () => fetchPublicCourse(slug as string),
    enabled: !!slug,
    staleTime: 5 * 60_000,
    retry: 1,
  });
}
