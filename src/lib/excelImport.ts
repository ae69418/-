import * as XLSX from 'xlsx';
import type { GeneratedStudentCredential } from '../types/madrasati.ts';

export interface ParsedStudentRow {
  name: string;
  className: string;
  sectionName?: string;
}

export async function parseStudentsSpreadsheet(file: File): Promise<ParsedStudentRow[]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('الملف فارغ ولا يحتوي على أوراق بيانات.');
  }
  const sheet = workbook.Sheets[firstSheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
  });

  const parsed: ParsedStudentRow[] = [];
  for (const row of rawRows) {
    const entries = Object.entries(row);
    let name = '';
    let className = '';
    let sectionName = '';

    for (const [key, val] of entries) {
      const k = key.trim().toLowerCase();
      const str = String(val ?? '').trim();
      if (!str) continue;

      if (
        k === 'الاسم' ||
        k === 'اسم الطالب' ||
        k === 'الاسم الكامل' ||
        k === 'name' ||
        k === 'student' ||
        k === 'student_name'
      ) {
        name = str;
      } else if (
        k === 'الصف' ||
        k === 'الصف الدراسي' ||
        k === 'class' ||
        k === 'grade'
      ) {
        className = str;
      } else if (k === 'الشعبة' || k === 'الفصل' || k === 'section') {
        sectionName = str;
      }
    }

    if (name && className) {
      parsed.push({ name, className, sectionName: sectionName || undefined });
    }
  }

  if (parsed.length === 0) {
    throw new Error(
      'لم يتم العثور على طلاب. تأكد من وجود عمودي "الاسم" و"الصف" في الملف.',
    );
  }

  return parsed;
}

export function downloadCredentialsExcel(
  credentials: GeneratedStudentCredential[],
  schoolName: string,
): void {
  const rows = credentials.map((c) => ({
    'اسم الطالب': c.name,
    'الرقم الطلابي': c.studentNumber,
    الصف: c.className,
    الشعبة: c.sectionName,
    'اسم مستخدم الطالب': c.username,
    'كود الطالب': c.code,
    'اسم مستخدم ولي الأمر': c.parentUsername,
    'كود ولي الأمر': c.parentCode,
  }));
  const sheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, 'بطاقات الدخول');
  const safeName = schoolName.replace(/[^\u0600-\u06FFa-zA-Z0-9_-]+/g, '_');
  XLSX.writeFile(workbook, `بطاقات_دخول_${safeName}.xlsx`);
}
