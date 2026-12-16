import type { Lecture } from './supabase';

export function isTentative(status?: string): boolean {
  return status?.trim() === 'טנטטיבי';
}

export function isUndatedTentative(lecture: Pick<Lecture, 'status' | 'date'>): boolean {
  return isTentative(lecture.status) && !lecture.date?.trim();
}

export function missingLectureFields(lecture: Pick<Lecture, 'status' | 'topic' | 'lecturer' | 'lecturerEmail' | 'lecturerPhone'>): string[] {
  if (isTentative(lecture.status)) return lecture.topic?.trim() ? [] : ['נושא / כותרת'];
  const missing: string[] = [];
  if (!lecture.lecturer?.trim()) missing.push('שם המרצה');
  if (!lecture.lecturerPhone?.trim()) missing.push('טלפון המרצה');
  if (!lecture.lecturerEmail?.trim()) missing.push('מייל המרצה');
  return missing;
}
