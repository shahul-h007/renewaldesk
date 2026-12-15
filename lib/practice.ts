import { calculateNextDueDate } from './due-date-engine';

export const examples = [
  { name: 'AC service', job: 'AC cleaning', customer: 'Faisal', months: 6, fee: 1200 },
  { name: 'Water purifiers', job: 'filter replacement', customer: 'Priya', months: 3, fee: 850 },
  { name: 'Vehicle service', job: 'car service', customer: 'Arjun', months: 6, fee: 2500 },
  { name: 'Pest control', job: 'pest treatment', customer: 'Maya', months: 3, fee: 1500 },
];
export const lessons = [
  ['Choose a customer', 'In Customers, add a name, phone and service. Pick a sample here or use the first one.'],
  ['Set a reminder', 'Choose how often this service repeats. The last visit was on 24 June. Watch the next date change.'],
  ['Prepare a message', 'On the due date, open WhatsApp from Today. Choose a template and review it before sending.'],
  ['Record the reply', 'Your customer wants the next available visit. Choose the status that matches the reply.'],
  ['Complete the job', 'The visit took place on the due date. Enter the amount collected to record it in Results.'],
  ['Your next visit is ready', 'Find completed visits in Results. The new due date is calculated from the visit you just recorded.'],
] as const;

export const intervals = [1, 3, 6, 12];
export const initial = { step: 0, example: 0, months: 6, amount: '1200', short: false, started: false, finished: false, dismissed: false };
export type Practice = typeof initial;
export function choose(example: number): Practice {
  const item = examples[example];
  return { ...initial, example, months: item.months, amount: String(item.fee), started: true };
}
export function schedule(months: number) {
  const due = calculateNextDueDate('2026-06-24', months);
  return { due, next: calculateNextDueDate(due, months) };
}
export const validAmount = (amount: string) => /^\d{1,7}$/.test(amount) && Number(amount)>0;
export function nextStep(state: Practice): Practice {
  if (state.step === 4 && !validAmount(state.amount)) return state;
  return state.step === lessons.length - 1
    ? { ...state, finished: true, dismissed: true }
    : { ...state, step: state.step + 1 };
}
export const practiceKey = (user: string, business: string) => 'rd:practice:v1:' + JSON.stringify([user,business]);

// Only fixed sample choices and a practice fee are persisted. No phones or drafts.
export function restore(raw: string | null): Practice {
  if (!raw) return initial;
  try {
    const p = JSON.parse(raw);
    if (!Number.isInteger(p.step) || p.step<0 || p.step>=lessons.length ||
        !Number.isInteger(p.example) || !examples[p.example] || !intervals.includes(p.months) ||
        typeof p.amount !== 'string' || !/^\d{0,7}$/.test(p.amount) ||
        (p.step===5 && !validAmount(p.amount)) ||
        [p.started,p.finished,p.short,p.dismissed].some(x=>typeof x !== 'boolean')) return initial;
    const { step, example, months, amount, started, finished, short, dismissed } = p;
    return { step, example, months, amount, started, finished, short, dismissed };
  } catch { return initial; }
}
