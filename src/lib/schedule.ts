export const days = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
const names: Record<string, string> = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
export const dayName = (day: string) => names[day] ?? day;

/** Splits vivo's `daily 03:00` / `weekly mon 03:00` into the pieces the form edits. */
export function parseSchedule(when: string | null): { at: string; weekly: string } {
  if (!when) return { at: '03:00', weekly: '' };
  const parts = when.split(' ');
  return parts[0] === 'weekly' ? { weekly: parts[1] ?? '', at: parts[2] ?? '03:00' } : { weekly: '', at: parts[1] ?? '03:00' };
}

export const describeSchedule = (when: string | null) => {
  if (!when) return 'Not scheduled';
  const { at, weekly } = parseSchedule(when);
  return weekly ? `Every ${dayName(weekly)} at ${at}` : `Every day at ${at}`;
};
