import { useState } from 'react';
import { BookOpen, ImagePlus, Megaphone, Send, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { compressImageFile } from '../lib/imageCompress.ts';
import type { Post, SafeUser, SchoolClass, Section } from '../types/madrasati.ts';

export function NewPostView({
  user,
  classes,
  sections,
  onCreated,
  onNotify,
}: {
  user: SafeUser;
  classes: SchoolClass[];
  sections: Section[];
  onCreated: (post: Post) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}) {
  const isAdmin = user.role === 'school_admin';
  const [postType, setPostType] = useState<'announcement' | 'homework'>('announcement');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [subject, setSubject] = useState('');
  const [dueDate, setDueDate] = useState(() =>
    new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10),
  );
  const [targetScope, setTargetScope] = useState<'school' | 'class' | 'section'>(
    isAdmin ? 'school' : 'class',
  );
  const [targetClassId, setTargetClassId] = useState(classes[0]?.id || '');
  const [targetSectionId, setTargetSectionId] = useState(sections[0]?.id || '');
  const [pendingImages, setPendingImages] = useState<string[]>([]);
  const [compressing, setCompressing] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    if (pendingImages.length + files.length > 4) {
      onNotify('error', 'يمكن إرفاق 4 صور كحد أقصى في المنشور الواحد.');
      e.target.value = '';
      return;
    }

    setCompressing(true);
    try {
      const compressed: string[] = [];
      for (const file of files) {
        const dataUrl = await compressImageFile(file);
        compressed.push(dataUrl);
      }
      setPendingImages((prev) => [...prev, ...compressed]);
      onNotify('success', 'تم ضغط الصورة وتجهيزها للرفع.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر معالجة الصورة.');
    } finally {
      setCompressing(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) {
      onNotify('error', 'يرجى كتابة العنوان ونص المنشور.');
      return;
    }
    if (postType === 'homework' && (!subject.trim() || !dueDate)) {
      onNotify('error', 'يرجى تحديد المادة وتاريخ التسليم للواجب.');
      return;
    }
    if (targetScope === 'class' && !targetClassId) {
      onNotify('error', 'يرجى اختيار الصف المستهدف.');
      return;
    }
    if (targetScope === 'section' && !targetSectionId) {
      onNotify('error', 'يرجى اختيار الشعبة المستهدفة.');
      return;
    }

    setSubmitting(true);
    try {
      const uploadedUrls: string[] = [];
      for (const dataUrl of pendingImages) {
        const up = await apiRequest<{ url: string }>('/api/uploads', {
          method: 'POST',
          body: JSON.stringify({ dataUrl }),
        });
        uploadedUrls.push(up.url);
      }

      const res = await apiRequest<{ post: Post }>('/api/posts', {
        method: 'POST',
        body: JSON.stringify({
          type: postType,
          title: title.trim(),
          body: body.trim(),
          subject: postType === 'homework' ? subject.trim() : undefined,
          dueDate: postType === 'homework' ? dueDate : undefined,
          targetScope,
          targetClassId: targetScope === 'class' ? targetClassId : undefined,
          targetSectionId: targetScope === 'section' ? targetSectionId : undefined,
          images: uploadedUrls,
        }),
      });

      onNotify('success', 'تم النشر وإرسال الإشعارات للطلاب بنجاح.');
      setTitle('');
      setBody('');
      setSubject('');
      setPendingImages([]);
      onCreated(res.post);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر نشر المحتوى.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6 shadow-sm space-y-5 max-w-3xl"
    >
      <div>
        <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
          إنشاء منشور جديد
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
          {isAdmin
            ? 'انشر تبليغاً أو واجباً لكل المدرسة أو لصف أو شعبة محددة.'
            : 'انشر تبليغاً أو واجباً للصفوف والشعب المخصصة لك فقط.'}
        </p>
      </div>

      {/* Type Switcher */}
      <div className="grid grid-cols-2 gap-2 p-1.5 rounded-2xl bg-slate-100 dark:bg-slate-800/80">
        <button
          type="button"
          onClick={() => setPostType('announcement')}
          className={`min-h-[44px] rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
            postType === 'announcement'
              ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <Megaphone className="w-4 h-4" />
          <span>تبليغ</span>
        </button>
        <button
          type="button"
          onClick={() => setPostType('homework')}
          className={`min-h-[44px] rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
            postType === 'homework'
              ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <BookOpen className="w-4 h-4" />
          <span>واجب مدرسي</span>
        </button>
      </div>

      {/* Target Scope */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            الجهة المستهدفة
          </label>
          <select
            value={targetScope}
            onChange={(e) =>
              setTargetScope(e.target.value as 'school' | 'class' | 'section')
            }
            className="w-full min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            {isAdmin && <option value="school">كل المدرسة</option>}
            <option value="class">صف محدد</option>
            <option value="section">شعبة محددة</option>
          </select>
        </div>

        {targetScope === 'class' && (
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              اختر الصف
            </label>
            <select
              value={targetClassId}
              onChange={(e) => setTargetClassId(e.target.value)}
              className="w-full min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="">— اختر الصف —</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {targetScope === 'section' && (
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              اختر الشعبة
            </label>
            <select
              value={targetSectionId}
              onChange={(e) => setTargetSectionId(e.target.value)}
              className="w-full min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="">— اختر الشعبة —</option>
              {sections.map((sec) => {
                const cls = classes.find((c) => c.id === sec.classId);
                return (
                  <option key={sec.id} value={sec.id}>
                    {cls ? `${cls.name} - ${sec.name}` : sec.name}
                  </option>
                );
              })}
            </select>
          </div>
        )}
      </div>

      {postType === 'homework' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              المادة الدراسية
            </label>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="مثال: الرياضيات"
              className="w-full min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              تاريخ التسليم
            </label>
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>
      )}

      <div>
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
          عنوان المنشور
        </label>
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="اكتب عنواناً واضحاً ومختصراً"
          className="w-full min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
        />
      </div>

      <div>
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
          نص {postType === 'homework' ? 'الواجب والتعليمات' : 'التبليغ'}
        </label>
        <textarea
          rows={5}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="اكتب التفاصيل الكاملة للطلاب وأولياء الأمور..."
          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600 leading-relaxed"
        />
      </div>

      {/* Compressed Image Upload */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 cursor-pointer transition-colors">
            <ImagePlus className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span>{compressing ? 'جاري ضغط الصورة...' : 'إرفاق صور (تضغط تلقائياً)'}</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              disabled={compressing}
              onChange={handleImagePick}
              className="sr-only"
            />
          </label>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            يُقبل JPG / PNG / WebP حتى 4 صور
          </span>
        </div>

        {pendingImages.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {pendingImages.map((src, idx) => (
              <div
                key={`pending-${idx}`}
                className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 aspect-square bg-slate-100 dark:bg-slate-800"
              >
                <img
                  src={src}
                  alt={`معاينة ${idx + 1}`}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover"
                />
                <button
                  type="button"
                  onClick={() =>
                    setPendingImages((prev) => prev.filter((_, i) => i !== idx))
                  }
                  aria-label="إزالة الصورة"
                  className="absolute top-1.5 left-1.5 min-w-[36px] min-h-[36px] rounded-full bg-slate-950/75 text-white flex items-center justify-center hover:bg-rose-600 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <button
        type="submit"
        disabled={submitting || compressing}
        className="w-full sm:w-auto min-h-[48px] px-7 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors shadow-sm disabled:opacity-60"
      >
        <Send className="w-4 h-4" />
        <span>{submitting ? 'جاري النشر...' : 'نشر وإرسال الإشعارات'}</span>
      </button>
    </form>
  );
}
