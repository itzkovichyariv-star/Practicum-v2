import { useState, type FormEvent } from 'react';
import { openMailto } from '../lib/openMailto';
import { dialPhone } from '../lib/dial';
import { SEMESTERS, normalizeSemester } from '../lib/semester';
import type { Lecture, Course } from '../lib/supabase';
import { randomId } from '../lib/dataApi';
import { isTentative, missingLectureFields } from '../lib/lectureDraft';
import { openCalendarEvent } from './pageShared';
import { getSession } from '../lib/session';
import {
  parseTime, checkTimeRange, suggestEndTime, usualDurationMinutes, formatDuration, timeOrEmpty,
} from '../lib/timeInput';
import Modal from './Modal';
import { buildAcademicDayMap, dayBlockers } from '../lib/academicCalendar';

/* The academic year is static data — read it once for every editor. */
const ACADEMIC_DAYS = buildAcademicDayMap();

/**
 * Why a date cannot host a lecture, or null. Yariv 2026-10-02: a guest lecture on a
 * shut day is a conflict "וצריך להתריע עליה כבר בנסיון לשמור אותה" — so the editor
 * says it the moment the date is chosen, and asks before saving it anyway.
 */
export function blockedReason(date: string | undefined, status?: string): string | null {
  const iso = (date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || (status || '').trim() === 'בוטל') return null;
  const b = dayBlockers(ACADEMIC_DAYS.get(iso) ?? []).find((x) => x.level === 'blocked');
  return b ? b.reason : null;
}
import TimeInput from './TimeInput';

const DEFAULT_TYPES = ['הרצאה', 'סדנה', 'סימולציה', 'מפגש', 'ייעוץ', 'סיור', 'אירוע'];
const DEFAULT_STATUSES = ['מאושר', 'ממתין לאישור', 'טנטטיבי', 'בקשה נשלחה', 'שינוי מתבצע', 'בוטל'];
const DELIVERY_MODES = ['פרונטלי', 'זום', 'היברידי'];

type Props = {
  lecture: Lecture | null; // null = new
  courses: Course[];
  years: string[];
  defaultCourseId?: string;
  defaultYear?: string;
  /** Pre-fill the date of a NEW lecture (ignored when editing an existing one).
   *  Set by the academic-year screen, which books a date first and the rest after —
   *  so "add a lecture on this day" opens this same editor, already on that day,
   *  rather than a second form that would have to be kept in step with this one. */
  defaultDate?: string;
  typeOptions?: string[];     // merged presets + existing data
  statusOptions?: string[];   // merged presets + existing data
  /** Every lecture — read only for the course's usual length, to suggest an end time. */
  lectures?: Lecture[];
  onSave: (l: Lecture) => void;
  onDelete?: (id: string) => void;
  onClose: () => void;
};

export default function LectureEditor({
  lecture, courses, years, defaultCourseId, defaultYear, defaultDate, typeOptions, statusOptions, lectures, onSave, onDelete, onClose,
}: Props) {
  const types = Array.from(new Set([...(typeOptions || []), ...DEFAULT_TYPES])).filter(Boolean);
  const statuses = Array.from(new Set([...(statusOptions || []), ...DEFAULT_STATUSES])).filter(Boolean);
  const isNew = !lecture;
  const [form, setForm] = useState<Lecture>({
    id: lecture?.id || randomId('lec'),
    type: lecture?.type || 'הרצאה',
    status: lecture?.status || 'ממתין לאישור',
    semester: normalizeSemester(lecture?.semester) || 'ב׳',
    courseId: lecture?.courseId || (defaultCourseId !== '__all__' ? defaultCourseId : ''),
    year: lecture?.year || (defaultYear !== '__all__' ? defaultYear : ''),
    date: lecture?.date || defaultDate || '',
    startTime: lecture?.startTime || '',
    endTime: lecture?.endTime || '',
    topic: lecture?.topic || '',
    lecturer: lecture?.lecturer || '',
    lecturerEmail: lecture?.lecturerEmail || '',
    lecturerPhone: lecture?.lecturerPhone || '',
    institution: lecture?.institution || 'אוניברסיטת אריאל',
    location: lecture?.location || '',
    link: lecture?.link || '',
    cost: lecture?.cost ?? '',
    notes: lecture?.notes || '',
  });

  function update<K extends keyof Lecture>(key: K, v: Lecture[K]) {
    setForm(f => ({ ...f, [key]: v }));
  }

  // The two time fields hold the text as typed; parseTime reads it (src/lib/timeInput.ts).
  const [timeFocus, setTimeFocus] = useState<'start' | 'end' | null>(null);
  const [showTimeErrors, setShowTimeErrors] = useState(false);
  const startParsed = parseTime(form.startTime);
  const endParsed = parseTime(form.endTime);
  const startValue = startParsed.ok ? startParsed.value : '';
  const range = checkTimeRange(form.startTime, form.endTime);
  const usual = usualDurationMinutes(lectures || [], form.courseId);
  // Only a start → offer an end. Offered, never filled in: a time nobody typed is what
  // this editor used to save. Not while the start is still being typed ("1" is not 01:00).
  const endSuggestion = startValue && endParsed.ok && !endParsed.value && timeFocus !== 'start'
    ? suggestEndTime(startValue, usual.minutes)
    : null;
  const rangeVisible = !range.ok && (showTimeErrors || timeFocus === null);
  const contactRequired = !isTentative(form.status);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const missing = missingLectureFields(form);
    if (missing.length) {
      alert('שדות חובה חסרים:\n• ' + missing.join('\n• '));
      return;
    }
    // Read the times again here, not only on blur: Enter inside a time field submits
    // before it was ever left. A time is saved as typed (normalised) or not at all.
    const start = parseTime(form.startTime);
    const end = parseTime(form.endTime);
    if (!start.ok || !end.ok || !checkTimeRange(form.startTime, form.endTime).ok) {
      setShowTimeErrors(true);
      document.getElementById(!start.ok ? 'lecture-start-time' : 'lecture-end-time')?.focus();
      return;
    }
    const blocked = blockedReason(form.date, form.status);
    if (blocked && !confirm(`⚠ התאריך הזה חסום: ${blocked}.\nהרצאה ביום כזה תסומן בלוח כ"להזיז".\n\nלשמור בכל זאת?`)) return;
    const selectedCourse = courses.find(c => c.id === form.courseId);
    const toSave: Lecture = {
      ...form,
      startTime: start.value,
      endTime: end.value,
      courseName: selectedCourse?.name || form.courseName,
    };
    onSave(toSave);
  }

  function openCall() {
    dialPhone(form.lecturerPhone, form.lecturer);
  }

  function openWhatsApp() {
    if (!form.lecturerPhone) { alert('לא הוזן טלפון של המרצה'); return; }
    let n = form.lecturerPhone.replace(/[^\d]/g, '');
    if (n.startsWith('0')) n = '972' + n.slice(1);
    window.open(`https://wa.me/${n}`, '_blank');
  }

  function openOutlookCompose() {
    if (!form.lecturerEmail) { alert('לא הוזן מייל של המרצה'); return; }
    const course = courses.find(c => c.id === form.courseId);
    const subject = encodeURIComponent(`${form.type}: ${course?.name || ''} — ${form.topic || ''}`);
    const body = encodeURIComponent(
`שלום ${form.lecturer || ''},

אנא אשר את הפרטים להלן:
קורס: ${course?.name || ''}
נושא: ${form.topic || ''}
תאריך: ${form.date || ''}  שעה: ${timeOrEmpty(form.startTime)}
מיקום: ${form.location || form.link || ''}

תודה,
ד״ר יריב איצקוביץ
`);
    openMailto(`mailto:${encodeURIComponent(form.lecturerEmail)}?subject=${subject}&body=${body}`);
  }

  function addToOutlookCalendar() {
    const course = courses.find(c => c.id === form.courseId);
    // The button used to be `disabled` without a date, so clicking it did
    // nothing at all and never reached this alert — the "nothing happens" bug.
    const res = openCalendarEvent({
      subject: `${form.type || 'הרצאה'}: ${form.topic || course?.name || ''}`,
      startDate: form.date,
      // The fields hold typed text ("1700"); the link needs HH:MM, or nothing.
      startTime: timeOrEmpty(form.startTime) || undefined,
      endTime: timeOrEmpty(form.endTime) || undefined,
      location: form.link || form.location || form.institution || '',
      body: [
        form.topic,
        course?.name ? 'קורס: ' + course.name : '',
        form.lecturer ? 'מרצה: ' + form.lecturer : '',
        form.lecturerEmail ? 'מייל: ' + form.lecturerEmail : '',
        form.notes ? 'הערות: ' + form.notes : '',
      ].filter(Boolean).join('\n'),
      attendeeEmail: form.lecturerEmail,
      account: getSession()?.profile.email || undefined,
    });
    if (res.reason === 'no-date') { alert('כדי לשריין ביומן צריך קודם לקבוע תאריך להרצאה.'); return; }
    if (res.reason === 'fallback-ics') {
      alert('הדפדפן חסם את חלון היומן, לכן הורד קובץ הזמנה (.ics) — פתחו אותו והאירוע ייכנס ליומן.');
    }
  }

  return (
    <Modal onClose={onClose} maxWidth="max-w-[800px]">
        <form onSubmit={handleSubmit} className="px-5 py-7 md:px-10 md:py-10">
          <div className="flex items-start justify-between gap-8 pb-6 border-b mb-8" style={{ borderColor: 'var(--divider)' }}>
            <div>
              <div className="chapter-mark mb-2">{isNew ? 'הרצאה חדשה' : 'עריכת הרצאה'}</div>
              <h2 className="serif text-[32px] leading-[1.1] tracking-tight" style={{ color: 'var(--ink)' }}>
                {form.topic || (isNew ? 'הוסף פרטים' : 'ללא נושא')}
              </h2>
            </div>
            <button type="button" onClick={onClose} className="mono text-[11px] uppercase tracking-[0.15em] font-semibold opacity-60 hover:opacity-100">סגור ✕</button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <Field label="סוג (בחר או הקלד חדש)">
              <Combobox value={form.type||''} onChange={v=>update('type',v)} options={types} placeholder="הרצאה / סדנה / סמינר..."/>
            </Field>
            <Field label="סטטוס"><Select value={form.status||''} onChange={v=>update('status',v)} options={statuses}/></Field>

            <Field label="קורס">
              <Select
                value={form.courseId||''}
                onChange={v=>update('courseId',v)}
                options={courses.map(c => ({ value: c.id, label: c.name }))}
                placeholder="בחר קורס"
              />
            </Field>
            <Field label="שנה אקדמית">
              <Select value={form.year||''} onChange={v=>update('year',v)} options={years} placeholder="בחר שנה" />
            </Field>

            <Field label="סמסטר"><Select value={form.semester||''} onChange={v=>update('semester',v)} options={[...SEMESTERS]}/></Field>
            <Field label="מוסד"><Input value={form.institution||''} onChange={v=>update('institution',v)} placeholder="אוניברסיטת אריאל"/></Field>

            <Field label="תאריך">
              <Input type="date" value={form.date||''} onChange={v=>update('date',v)}/>
              {blockedReason(form.date, form.status) && (
                <div data-date-blocked role="alert" className="mt-1.5 rounded-lg px-2.5 py-1.5 text-[12.5px] font-semibold"
                  style={{ background: '#FDECEA', color: '#B71C1C', border: '1px solid #D32F2F' }}>
                  ⚠ תאריך חסום: {blockedReason(form.date, form.status)}. הרצאה ביום כזה תסומן בלוח "להזיז".
                </div>
              )}
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="שעת התחלה">
                <TimeInput id="lecture-start-time" name="lecture-start" value={form.startTime} onChange={v=>update('startTime',v)}
                  showError={showTimeErrors} onFocus={()=>setTimeFocus('start')} onBlur={()=>setTimeFocus(null)}
                  style={{ padding: '12px 16px', fontSize: '14.5px' }}/>
              </Field>
              <Field label="שעת סיום">
                <TimeInput id="lecture-end-time" name="lecture-end" value={form.endTime} onChange={v=>update('endTime',v)}
                  showError={showTimeErrors} onFocus={()=>setTimeFocus('end')} onBlur={()=>setTimeFocus(null)}
                  placeholder="למשל 20:00"
                  style={{ padding: '12px 16px', fontSize: '14.5px' }}/>
              </Field>
              {endSuggestion && (
                <div data-end-suggestion className="col-span-full flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] leading-snug"
                  style={{ color: 'var(--text-soft)' }}>
                  {endSuggestion.ok ? (
                    <>
                      <button type="button" onClick={() => update('endTime', endSuggestion.value)}
                        className="mono text-[12px] font-semibold px-2.5 py-1 rounded-full"
                        style={{ color: 'var(--accent)', border: '1px solid var(--accent)', background: 'transparent', cursor: 'pointer' }}>
                        סיום ב‑<span dir="ltr">{endSuggestion.value}</span>
                      </button>
                      <span>
                        {usual.fromCourse
                          ? `לפי אורך ההרצאה הרגיל בקורס (${formatDuration(usual.minutes)})`
                          : `${formatDuration(usual.minutes)} אחרי ההתחלה`}
                      </span>
                    </>
                  ) : (
                    <span>{formatDuration(usual.minutes)} אחרי <span dir="ltr">{startValue}</span> זה כבר אחרי חצות — הקלד/י שעת סיום.</span>
                  )}
                </div>
              )}
              {rangeVisible && !range.ok && (
                <div role="alert" data-time-range-error className="col-span-full flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] leading-snug"
                  style={{ color: 'var(--tl-red)' }}>
                  <span>{range.error}. הרצאה מסתיימת באותו יום שבו התחילה — ההרצאה לא תישמר כך.</span>
                  {range.fix && (
                    <button type="button" onClick={() => update('endTime', range.fix)}
                      className="mono text-[12px] font-semibold px-2.5 py-1 rounded-full"
                      style={{ color: 'var(--accent)', border: '1px solid var(--accent)', background: 'transparent', cursor: 'pointer' }}>
                      התכוונת ל‑<span dir="ltr">{range.fix}</span>?
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="col-span-full">
              <Field label="נושא / כותרת"><Input value={form.topic||''} onChange={v=>update('topic',v)} placeholder="למשל: בניית תכנית התערבות"/></Field>
            </div>

            <Field label="שם המרצה" required={contactRequired}><Input value={form.lecturer||''} onChange={v=>update('lecturer',v)} placeholder="שם מלא" highlight={contactRequired && !form.lecturer?.trim()}/></Field>
            <Field label="מייל המרצה" required={contactRequired}><Input type="email" value={form.lecturerEmail||''} onChange={v=>update('lecturerEmail',v)} placeholder="name@example.com" highlight={contactRequired && !form.lecturerEmail?.trim()}/></Field>
            <Field label="טלפון המרצה" required={contactRequired}><Input value={form.lecturerPhone||''} onChange={v=>update('lecturerPhone',v)} placeholder="05X-XXXXXXX" highlight={contactRequired && !form.lecturerPhone?.trim()}/></Field>
            {!contactRequired && <p className="col-span-full text-sm" style={{ color: 'var(--text-soft)' }}>
              באירוע טנטטיבי אפשר להשאיר תאריך ופרטי מרצה פתוחים עד לתיאום.
            </p>}
            <Field label="אופן העברה"><Select value={form.location||''} onChange={v=>update('location',v)} options={DELIVERY_MODES} placeholder="בחר..."/></Field>

            <div className="col-span-full">
              <Field label="קישור / כיתה (זום או מיקום פיזי)"><Input value={form.link||''} onChange={v=>update('link',v)} placeholder="https://... או בניין 100 כיתה 301"/></Field>
            </div>

            <Field label="עלות (₪)"><Input value={String(form.cost ?? '')} onChange={v=>update('cost', v)} placeholder="0"/></Field>
            <div />

            <div className="col-span-full">
              <Field label="הערות"><Textarea value={form.notes||''} onChange={v=>update('notes',v)} rows={3}/></Field>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 pt-8 mt-8 border-t" style={{ borderColor: 'var(--divider)' }}>
            <button type="submit" style={{
              display: 'inline-block', padding: '12px 22px', fontSize: '13px', fontWeight: 600,
              background: 'var(--accent)', color: 'white', border: 'none', borderRadius: '999px',
              cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0,
            }}>{isNew ? 'צור הרצאה' : 'שמור שינויים'} →</button>
            <button type="button" onClick={addToOutlookCalendar}
              title={form.date ? 'פתח את היומן עם פרטי ההרצאה' : 'קבעו תאריך להרצאה כדי לשריין ביומן'} style={{
              display: 'inline-block', padding: '12px 20px', fontSize: '12px', fontWeight: 600,
              background: 'transparent', color: 'var(--accent)', border: '1px solid var(--accent)',
              borderRadius: '999px', cursor: 'pointer',
              whiteSpace: 'nowrap', flexShrink: 0, opacity: form.date ? 1 : 0.55,
            }}>📅 פתח יומן אריאל</button>
            <button type="button" onClick={openCall} disabled={!form.lecturerPhone} style={{
              display: 'inline-block', padding: '12px 20px', fontSize: '12px', fontWeight: 600,
              background: 'transparent', color: 'var(--accent)', border: '1px solid var(--accent)',
              borderRadius: '999px', cursor: form.lecturerPhone ? 'pointer' : 'not-allowed',
              whiteSpace: 'nowrap', flexShrink: 0, opacity: form.lecturerPhone ? 1 : 0.4,
            }}>📞 התקשר למרצה</button>
            <button type="button" onClick={openWhatsApp} disabled={!form.lecturerPhone} style={{
              display: 'inline-block', padding: '12px 20px', fontSize: '12px', fontWeight: 600,
              background: 'transparent', color: 'var(--accent)', border: '1px solid var(--accent)',
              borderRadius: '999px', cursor: form.lecturerPhone ? 'pointer' : 'not-allowed',
              whiteSpace: 'nowrap', flexShrink: 0, opacity: form.lecturerPhone ? 1 : 0.4,
            }}>WhatsApp</button>
            <button type="button" onClick={openOutlookCompose} disabled={!form.lecturerEmail} style={{
              display: 'inline-block', padding: '12px 20px', fontSize: '12px', fontWeight: 600,
              background: 'transparent', color: 'var(--accent)', border: '1px solid var(--accent)',
              borderRadius: '999px', cursor: form.lecturerEmail ? 'pointer' : 'not-allowed',
              whiteSpace: 'nowrap', flexShrink: 0, opacity: form.lecturerEmail ? 1 : 0.4,
            }}>מייל למרצה (Outlook)</button>
            {!isNew && onDelete && (
              <button
                type="button"
                onClick={() => { if (confirm('למחוק הרצאה זו?')) onDelete(form.id); }}
                className="mono text-[11.5px] uppercase tracking-[0.15em] font-semibold mr-auto hover:opacity-70"
                style={{ color: 'var(--accent)' }}
              >
                🗑 מחק
              </button>
            )}
            <button type="button" onClick={onClose} className="mono text-[11.5px] uppercase tracking-[0.15em] font-semibold opacity-60 hover:opacity-100">
              בטל
            </button>
          </div>
        </form>
    </Modal>
  );
}

/* ==== Form primitives ==== */

function Field({ label, children, required }: { label: string; children: any; required?: boolean }) {
  return (
    <label className="block">
      <span className="small-caps block mb-1.5" style={{ letterSpacing: '0.12em' }}>
        {label}
        {required && <span style={{ color: 'var(--accent)', marginRight: '3px' }}>*</span>}
      </span>
      {children}
    </label>
  );
}

function Input({
  value, onChange, type = 'text', placeholder, highlight,
}: { value: string; onChange: (v: string) => void; type?: string; placeholder?: string; highlight?: boolean }) {
  return (
    <input
      type={type}
      value={value}
      onChange={e => onChange(e.target.value)}
      placeholder={placeholder}
      className="input"
      style={{
        padding: '12px 16px', fontSize: '14.5px',
        borderColor: highlight ? 'rgba(122,30,43,0.5)' : undefined,
        background: highlight ? 'rgba(122,30,43,0.03)' : undefined,
      }}
    />
  );
}

function Textarea({
  value, onChange, rows = 3,
}: { value: string; onChange: (v: string) => void; rows?: number }) {
  return (
    <textarea
      value={value}
      onChange={e => onChange(e.target.value)}
      rows={rows}
      className="input"
      style={{ padding: '12px 16px', fontSize: '14.5px', resize: 'vertical', minHeight: '72px' }}
    />
  );
}

function Combobox({
  value, onChange, options, placeholder,
}: { value: string; onChange: (v: string) => void; options: string[]; placeholder?: string }) {
  const listId = 'cb-' + Math.random().toString(36).slice(2, 8);
  return (
    <>
      <input
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        list={listId}
        className="input"
        style={{ padding: '12px 16px', fontSize: '14.5px' }}
      />
      <datalist id={listId}>
        {options.map(o => <option key={o} value={o} />)}
      </datalist>
    </>
  );
}

function Select({
  value, onChange, options, placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  options: (string | { value: string; label: string })[];
  placeholder?: string;
}) {
  const opts = options.map(o => typeof o === 'string' ? { value: o, label: o } : o);
  return (
    <select
      value={value}
      onChange={e => onChange(e.target.value)}
      className="input"
      style={{
        padding: '12px 16px',
        fontSize: '14.5px',
        appearance: 'none',
        WebkitAppearance: 'none',
        backgroundImage:
          'linear-gradient(45deg, transparent 50%, var(--accent) 50%), linear-gradient(135deg, var(--accent) 50%, transparent 50%)',
        backgroundPosition: 'calc(100% - 14px) center, calc(100% - 10px) center',
        backgroundSize: '5px 5px',
        backgroundRepeat: 'no-repeat',
        paddingLeft: '28px',
      }}
    >
      {placeholder && <option value="">{placeholder}</option>}
      {opts.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}
