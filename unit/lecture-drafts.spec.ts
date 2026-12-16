import { expect, test } from '@playwright/test';
import { isUndatedTentative, missingLectureFields } from '../src/lib/lectureDraft';

const draft = { status: 'טנטטיבי', date: '', topic: 'סיור תואר ראשון', lecturer: '', lecturerEmail: '', lecturerPhone: '' };

test('an undated tentative event needs no invented lecturer or contact information', () => {
  expect(missingLectureFields(draft)).toEqual([]);
  expect(isUndatedTentative(draft)).toBe(true);
  expect(isUndatedTentative({ ...draft, date: '2027-06-03' })).toBe(false);
});

test('blank tentative titles are rejected, and confirmed contact validation is unchanged', () => {
  expect(missingLectureFields({ ...draft, topic: ' ' })).toEqual(['נושא / כותרת']);
  expect(missingLectureFields({ ...draft, status: 'מאושר' })).toEqual(['שם המרצה', 'טלפון המרצה', 'מייל המרצה']);
  expect(missingLectureFields({ ...draft, status: 'ממתין לאישור', lecturer: 'Test', lecturerPhone: '000', lecturerEmail: 'test@example.com' })).toEqual([]);
});
