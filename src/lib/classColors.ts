import type { ClassColorKey } from '../types/madrasati.ts';

export interface ClassColorTheme {
  key: ClassColorKey;
  label: string;
  dotClass: string;
  badgeClass: string;
  borderAccentClass: string;
}

export const CLASS_COLOR_THEMES: ClassColorTheme[] = [
  {
    key: 'blue',
    label: 'أزرق',
    dotClass: 'bg-blue-600',
    badgeClass:
      'bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800',
    borderAccentClass: 'border-r-4 border-r-blue-600',
  },
  {
    key: 'emerald',
    label: 'أخضر',
    dotClass: 'bg-emerald-600',
    badgeClass:
      'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
    borderAccentClass: 'border-r-4 border-r-emerald-600',
  },
  {
    key: 'violet',
    label: 'بنفسجي',
    dotClass: 'bg-violet-600',
    badgeClass:
      'bg-violet-50 dark:bg-violet-950/70 text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-800',
    borderAccentClass: 'border-r-4 border-r-violet-600',
  },
  {
    key: 'amber',
    label: 'ذهبي',
    dotClass: 'bg-amber-500',
    badgeClass:
      'bg-amber-50 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800',
    borderAccentClass: 'border-r-4 border-r-amber-500',
  },
  {
    key: 'rose',
    label: 'وردي',
    dotClass: 'bg-rose-600',
    badgeClass:
      'bg-rose-50 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800',
    borderAccentClass: 'border-r-4 border-r-rose-600',
  },
  {
    key: 'teal',
    label: 'تركواز',
    dotClass: 'bg-teal-600',
    badgeClass:
      'bg-teal-50 dark:bg-teal-950/70 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-800',
    borderAccentClass: 'border-r-4 border-r-teal-600',
  },
  {
    key: 'indigo',
    label: 'نيلي',
    dotClass: 'bg-indigo-600',
    badgeClass:
      'bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800',
    borderAccentClass: 'border-r-4 border-r-indigo-600',
  },
  {
    key: 'orange',
    label: 'برتقالي',
    dotClass: 'bg-orange-500',
    badgeClass:
      'bg-orange-50 dark:bg-orange-950/70 text-orange-700 dark:text-orange-300 border-orange-200 dark:border-orange-800',
    borderAccentClass: 'border-r-4 border-r-orange-500',
  },
];

export function getClassColorTheme(
  color?: ClassColorKey,
  fallbackIndex = 0,
): ClassColorTheme {
  const found = color ? CLASS_COLOR_THEMES.find((t) => t.key === color) : undefined;
  if (found) return found;
  return CLASS_COLOR_THEMES[Math.abs(fallbackIndex) % CLASS_COLOR_THEMES.length];
}

export const SCHOOL_SUBJECT_PRESETS: string[] = [
  'الرياضيات',
  'العلوم',
  'اللغة العربية',
  'اللغة الإنجليزية',
  'التربية الإسلامية',
  'الدراسات الاجتماعية',
  'الحاسب والمهارات الرقمية',
  'الفيزياء',
  'الكيمياء',
  'الأحياء',
];

