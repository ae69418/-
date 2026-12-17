import { jsPDF } from 'jspdf';
import defaultSchoolEmblemUrl from '../assets/images/school_emblem_icon_1797298603715.jpg';
import { formatBaghdadDateTime } from './baghdadDate.ts';
import { formatThousands, numberToArabicIraqiDinar } from './tafqeet.ts';

export interface ReceiptPdfPayload {
  schoolName: string;
  schoolLogoUrl?: string;
  receiptNumber: number | string;
  dateIso: string;
  studentName: string;
  studentNumber?: string;
  className?: string;
  sectionName?: string;
  paidAmount: number;
  remainingAfter: number;
  methodLabel?: string;
  notes?: string;
  recordedByName?: string;
  receiptTitle?: string;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

async function ensureCairoFontsLoaded(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  try {
    await document.fonts.ready;
    await Promise.allSettled([
      document.fonts.load('400 28px Cairo'),
      document.fonts.load('600 30px Cairo'),
      document.fonts.load('700 36px Cairo'),
      document.fonts.load('800 54px Cairo'),
    ]);
  } catch {
    // Proceed with loaded system/webfont fallback
  }
}

export function buildReceiptShareText(payload: ReceiptPdfPayload): string {
  const dateText = formatBaghdadDateTime(payload.dateIso);
  const amountWords = numberToArabicIraqiDinar(payload.paidAmount);
  const lines = [
    `*${payload.schoolName}*`,
    `${payload.receiptTitle || 'وصل قبض'} رقم #${payload.receiptNumber}`,
    `التاريخ والوقت: ${dateText}`,
    `اسم الطالب: ${payload.studentName}`,
    `المبلغ المدفوع: ${formatThousands(payload.paidAmount)} دينار عراقي${amountWords ? ` (${amountWords})` : ''}`,
    `المتبقي عليه: ${formatThousands(payload.remainingAfter)} دينار عراقي`,
  ];
  if (payload.methodLabel) lines.push(`طريقة الدفع: ${payload.methodLabel}`);
  if (payload.notes) lines.push(`البيان: ${payload.notes}`);
  return lines.join('\n');
}

export async function generateReceiptPdfBlob(
  payload: ReceiptPdfPayload,
): Promise<{ blob: Blob; fileName: string }> {
  await ensureCairoFontsLoaded();

  // A5 Portrait at ~254 DPI (148mm x 210mm -> 1480 x 2100 px)
  const W = 1480;
  const H = 2100;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('تعذر إنشاء لوحة الرسم الخاصة بملف PDF.');
  }

  ctx.direction = 'rtl';

  // Pure white sheet background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);

  // Outer receipt frame
  const pad = 64;
  drawRoundedRect(ctx, pad, pad, W - pad * 2, H - pad * 2, 36);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#CBD5E1';
  ctx.stroke();

  // Top blue accent bar inside frame
  ctx.save();
  drawRoundedRect(ctx, pad, pad, W - pad * 2, 22, 12);
  ctx.fillStyle = '#1D63DC';
  ctx.fill();
  ctx.restore();

  let y = pad + 56;

  // School Emblem / Logo (centered)
  const logoImg =
    (await loadImage(payload.schoolLogoUrl || '')) || (await loadImage(defaultSchoolEmblemUrl));
  if (logoImg) {
    const logoSize = 132;
    const logoX = (W - logoSize) / 2;
    ctx.save();
    ctx.beginPath();
    ctx.arc(W / 2, y + logoSize / 2, logoSize / 2, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(logoImg, logoX, y, logoSize, logoSize);
    ctx.restore();

    ctx.beginPath();
    ctx.arc(W / 2, y + logoSize / 2, logoSize / 2 + 2, 0, Math.PI * 2);
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#E2E8F0';
    ctx.stroke();

    y += logoSize + 28;
  } else {
    y += 12;
  }

  // Prominent School Name (top center, bold & large)
  ctx.fillStyle = '#0F172A';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = '800 54px Cairo, sans-serif';
  const schoolLines = wrapTextLines(ctx, payload.schoolName || 'المدرسة', W - 220);
  for (const line of schoolLines) {
    ctx.fillText(line, W / 2, y);
    y += 66;
  }

  y += 10;

  // Receipt title pill ("وصل قبض")
  const titleText = payload.receiptTitle || 'وصل قبض';
  ctx.font = '800 36px Cairo, sans-serif';
  const titleWidth = Math.max(260, ctx.measureText(titleText).width + 96);
  const pillH = 66;
  drawRoundedRect(ctx, (W - titleWidth) / 2, y, titleWidth, pillH, 20);
  ctx.fillStyle = '#EFF6FF';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#93C5FD';
  ctx.stroke();

  ctx.fillStyle = '#1D4ED8';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(titleText, W / 2, y + pillH / 2 + 2);
  y += pillH + 34;

  // Sequential Receipt Number + Iraq Gregorian Date & Time
  const formattedDateTime = formatBaghdadDateTime(payload.dateIso);
  const metaBoxX = pad + 44;
  const metaBoxW = W - (pad + 44) * 2;
  drawRoundedRect(ctx, metaBoxX, y, metaBoxW, 92, 20);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#E2E8F0';
  ctx.stroke();

  ctx.textBaseline = 'middle';
  // Right side in RTL: Receipt number
  ctx.textAlign = 'right';
  ctx.font = '700 28px Cairo, sans-serif';
  ctx.fillStyle = '#334155';
  ctx.fillText(`رقم الوصل: #${payload.receiptNumber}`, metaBoxX + metaBoxW - 30, y + 46);

  // Left side in RTL: Date & Time
  ctx.textAlign = 'left';
  ctx.font = '600 25px Cairo, sans-serif';
  ctx.fillStyle = '#475569';
  ctx.fillText(formattedDateTime, metaBoxX + 30, y + 46);

  y += 126;

  // Same Row Summary Strip: اسم الطالب | المبلغ المدفوع | المتبقي عليه
  const stripX = metaBoxX;
  const stripW = metaBoxW;
  const stripH = 166;
  drawRoundedRect(ctx, stripX, y, stripW, stripH, 24);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#94A3B8';
  ctx.stroke();

  // Column dividers (3 equal columns, RTL order: Right=Student, Center=Paid, Left=Remaining)
  const colW = stripW / 3;
  ctx.beginPath();
  ctx.moveTo(stripX + colW, y + 20);
  ctx.lineTo(stripX + colW, y + stripH - 20);
  ctx.moveTo(stripX + colW * 2, y + 20);
  ctx.lineTo(stripX + colW * 2, y + stripH - 20);
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#E2E8F0';
  ctx.stroke();

  const col1Center = stripX + colW * 2.5; // Rightmost = اسم الطالب
  const col2Center = stripX + colW * 1.5; // Middle = المبلغ المدفوع
  const col3Center = stripX + colW * 0.5; // Leftmost = المتبقي عليه

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  // Col 1: اسم الطالب
  ctx.font = '700 23px Cairo, sans-serif';
  ctx.fillStyle = '#64748B';
  ctx.fillText('اسم الطالب', col1Center, y + 24);
  ctx.font = '800 30px Cairo, sans-serif';
  ctx.fillStyle = '#0F172A';
  const stuNameLines = wrapTextLines(ctx, payload.studentName, colW - 36).slice(0, 2);
  stuNameLines.forEach((ln, idx) => {
    ctx.fillText(ln, col1Center, y + 66 + idx * 38);
  });

  // Col 2: المبلغ المدفوع
  ctx.font = '700 23px Cairo, sans-serif';
  ctx.fillStyle = '#047857';
  ctx.fillText('المبلغ المدفوع', col2Center, y + 24);
  ctx.font = '800 36px Cairo, sans-serif';
  ctx.fillStyle = '#059669';
  ctx.fillText(`${formatThousands(payload.paidAmount)} د.ع`, col2Center, y + 72);

  // Col 3: المتبقي عليه
  ctx.font = '700 23px Cairo, sans-serif';
  ctx.fillStyle = '#BE123C';
  ctx.fillText('المتبقي عليه', col3Center, y + 24);
  ctx.font = '800 36px Cairo, sans-serif';
  ctx.fillStyle = payload.remainingAfter > 0 ? '#E11D48' : '#059669';
  ctx.fillText(`${formatThousands(payload.remainingAfter)} د.ع`, col3Center, y + 72);

  y += stripH + 30;

  // Amount in Words + Formatted Digits Box
  const wordsStr = numberToArabicIraqiDinar(payload.paidAmount);
  const fullWordsLine = `${formatThousands(payload.paidAmount)} دينار عراقي${wordsStr ? ` — ${wordsStr}` : ''}`;
  ctx.font = '700 30px Cairo, sans-serif';
  const wordsLines = wrapTextLines(ctx, fullWordsLine, stripW - 64);
  const wordsBoxH = 74 + wordsLines.length * 46;

  drawRoundedRect(ctx, stripX, y, stripW, wordsBoxH, 22);
  ctx.fillStyle = '#ECFDF5';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#6EE7B7';
  ctx.stroke();

  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.font = '700 23px Cairo, sans-serif';
  ctx.fillStyle = '#047857';
  ctx.fillText('المبلغ بالأرقام والحروف:', stripX + stripW - 32, y + 22);

  ctx.font = '800 29px Cairo, sans-serif';
  ctx.fillStyle = '#065F46';
  wordsLines.forEach((ln, idx) => {
    ctx.fillText(ln, stripX + stripW - 32, y + 60 + idx * 44);
  });

  y += wordsBoxH + 32;

  // Additional details rows
  const detailRows: Array<{ label: string; value: string }> = [
    {
      label: 'الصف والشعبة:',
      value: `${payload.className || '—'}${payload.sectionName ? ` - ${payload.sectionName}` : ''}`,
    },
    ...(payload.studentNumber ? [{ label: 'الرقم الطلابي:', value: payload.studentNumber }] : []),
    ...(payload.methodLabel ? [{ label: 'طريقة الدفع:', value: payload.methodLabel }] : []),
    ...(payload.notes ? [{ label: 'البيان / الملاحظة:', value: payload.notes }] : []),
    ...(payload.recordedByName
      ? [{ label: 'الموظف المستلم:', value: payload.recordedByName }]
      : []),
  ];

  const detailCardH = detailRows.length * 64 + 28;
  drawRoundedRect(ctx, stripX, y, stripW, detailCardH, 22);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#E2E8F0';
  ctx.stroke();

  detailRows.forEach((row, idx) => {
    const rowY = y + 18 + idx * 64;
    if (idx > 0) {
      ctx.beginPath();
      ctx.moveTo(stripX + 28, rowY);
      ctx.lineTo(stripX + stripW - 28, rowY);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#E2E8F0';
      ctx.stroke();
    }
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    ctx.font = '700 25px Cairo, sans-serif';
    ctx.fillStyle = '#64748B';
    ctx.fillText(row.label, stripX + stripW - 30, rowY + 34);

    ctx.textAlign = 'left';
    ctx.font = '700 26px Cairo, sans-serif';
    ctx.fillStyle = '#0F172A';
    ctx.fillText(row.value, stripX + 30, rowY + 34);
  });

  // Bottom Signature Boxes (side-by-side)
  const sigTopY = H - pad - 300;
  const sigGap = 48;
  const sigBoxW = (stripW - sigGap) / 2;
  const sigBoxH = 196;

  // Right box in RTL: توقيع الإدارة
  const adminSigX = stripX + sigBoxW + sigGap;
  drawRoundedRect(ctx, adminSigX, sigTopY, sigBoxW, sigBoxH, 20);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#CBD5E1';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = '700 26px Cairo, sans-serif';
  ctx.fillStyle = '#334155';
  ctx.fillText('توقيع الإدارة', adminSigX + sigBoxW / 2, sigTopY + 24);

  ctx.beginPath();
  ctx.moveTo(adminSigX + 48, sigTopY + sigBoxH - 42);
  ctx.lineTo(adminSigX + sigBoxW - 48, sigTopY + sigBoxH - 42);
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#64748B';
  ctx.stroke();

  // Left box in RTL: توقيع المستلم
  const recSigX = stripX;
  drawRoundedRect(ctx, recSigX, sigTopY, sigBoxW, sigBoxH, 20);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#CBD5E1';
  ctx.stroke();

  ctx.font = '700 26px Cairo, sans-serif';
  ctx.fillStyle = '#334155';
  ctx.fillText('توقيع المستلم', recSigX + sigBoxW / 2, sigTopY + 24);

  ctx.beginPath();
  ctx.moveTo(recSigX + 48, sigTopY + sigBoxH - 42);
  ctx.lineTo(recSigX + sigBoxW - 48, sigTopY + sigBoxH - 42);
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#64748B';
  ctx.stroke();

  // Footer
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '600 21px Cairo, sans-serif';
  ctx.fillStyle = '#94A3B8';
  ctx.fillText(
    'نظام مدرستي للإدارة المدرسية — التوقيت المعتمد: بغداد (Asia/Baghdad)',
    W / 2,
    H - pad - 48,
  );

  // Convert high-DPI canvas to A5 Portrait PDF
  const imgData = canvas.toDataURL('image/png', 1.0);
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a5',
    compress: true,
  });
  pdf.addImage(imgData, 'PNG', 0, 0, 148, 210, undefined, 'FAST');

  const safeStudent = payload.studentName.replace(/[^\u0600-\u06FFa-zA-Z0-9_-]+/g, '_');
  const fileName = `وصل_قبض_${payload.receiptNumber}_${safeStudent}.pdf`;
  const blob = pdf.output('blob');
  return { blob, fileName };
}

export async function downloadReceiptPdf(payload: ReceiptPdfPayload): Promise<string> {
  const { blob, fileName } = await generateReceiptPdfBlob(payload);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return fileName;
}
