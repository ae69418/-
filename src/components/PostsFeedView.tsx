import { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Eye,
  ListChecks,
  Megaphone,
  Newspaper,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { prepareDocumentOrImageUpload } from '../lib/imageCompress.ts';
import { useOriginDialog } from '../lib/originTransition.tsx';
import type { HomeworkSubmission, Post, SafeUser } from '../types/madrasati.ts';
import { HomeworkSubmissionsSheet, ReadReceiptsSheet } from './AcademicExtrasViews.tsx';
import { HomeworkChecklistSheet } from './HomeworkChecklistSheet.tsx';
import {
  BottomSheet,
  ConfirmModal,
  EmptyState,
  ImageWithFallback,
  SkeletonFeed,
  formatArabicDate,
  formatArabicDateTime,
} from './UiPrimitives.tsx';

type PostFilter = 'all' | 'announcement' | 'homework' | 'saved';

export function PostsFeedView({
  user,
  selectedChildId,
  posts,
  loading,
  onPostsChange,
  onNotify,
  onNavigateCompose,
  onRefreshPosts,
}: {
  user: SafeUser;
  selectedChildId?: string | null;
  posts: Post[];
  loading: boolean;
  onPostsChange: (next: Post[]) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
  onNavigateCompose?: () => void;
  onRefreshPosts?: () => Promise<void>;
}) {
  const [filter, setFilter] = useState<PostFilter>('all');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Post | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Student Homework Submission Sheet
  const [submitTarget, setSubmitTarget] = useState<Post | null>(null);
  const [subNote, setSubNote] = useState('');
  const [subFile, setSubFile] = useState<{
    url: string;
    fileName: string;
    mimeType: string;
  } | null>(null);
  const [uploadingSub, setUploadingSub] = useState(false);
  const [savingSub, setSavingSub] = useState(false);

  // Teacher/Admin Homework Submissions, Checklist (done/missed) & Admin Read Receipts
  const [submissionsPost, setSubmissionsPost] = useState<Post | null>(null);
  const [checklistPost, setChecklistPost] = useState<Post | null>(null);
  const [receiptTarget, setReceiptTarget] = useState<{
    itemType: 'post' | 'message';
    itemId: string;
    title: string;
  } | null>(null);

  const markedPostIdsRef = useRef<Set<string>>(new Set());
  const lastLightImgRef = useRef<string | null>(null);
  if (lightboxImage) lastLightImgRef.current = lightboxImage;

  const lightboxAnim = useOriginDialog(Boolean(lightboxImage), () =>
    setLightboxImage(null),
  );

  useEffect(() => {
    markedPostIdsRef.current.clear();
  }, [selectedChildId]);

  useEffect(() => {
    if (user.role !== 'student' && user.role !== 'parent') return;
    const unmarked = posts
      .map((p) => p.id)
      .filter((id) => !markedPostIdsRef.current.has(id));
    if (unmarked.length === 0) return;
    for (const id of unmarked) markedPostIdsRef.current.add(id);
    const qs =
      user.role === 'parent' && selectedChildId
        ? `?studentId=${encodeURIComponent(selectedChildId)}`
        : '';
    void apiRequest(`/api/read-receipts/mark${qs}`, {
      method: 'POST',
      body: JSON.stringify({ itemType: 'post', itemIds: unmarked }),
    }).catch(() => undefined);
  }, [posts, selectedChildId, user.role]);

  const filteredPosts = posts.filter((p) => {
    if (filter === 'announcement') return p.type === 'announcement';
    if (filter === 'homework') return p.type === 'homework';
    if (filter === 'saved') return Boolean(p.isSaved);
    return true;
  });

  const handleToggleSave = async (post: Post) => {
    try {
      const res = await apiRequest<{ isSaved: boolean }>(`/api/posts/${post.id}/save`, {
        method: 'POST',
      });
      onPostsChange(
        posts.map((p) => (p.id === post.id ? { ...p, isSaved: res.isSaved } : p)),
      );
      onNotify(
        'success',
        res.isSaved ? 'تم حفظ المنشور في المحفوظات.' : 'تمت إزالة المنشور من المحفوظات.',
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر تحديث الحفظ.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/posts/${deleteTarget.id}`, { method: 'DELETE' });
      onPostsChange(posts.filter((p) => p.id !== deleteTarget.id));
      onNotify('success', 'تم حذف المنشور بنجاح.');
      setDeleteTarget(null);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر حذف المنشور.');
    } finally {
      setDeleting(false);
    }
  };

  const handlePickSolution = async (file: File | undefined) => {
    if (!file) return;
    setUploadingSub(true);
    try {
      const prepared = await prepareDocumentOrImageUpload(file);
      const uploaded = await apiRequest<{
        url: string;
        fileName: string;
        mimeType: string;
      }>('/api/files/upload', {
        method: 'POST',
        body: JSON.stringify(prepared),
      });
      setSubFile(uploaded);
      onNotify('success', 'تم رفع ملف الحل بنجاح، اضغط إرسال لتسليم الواجب.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر رفع ملف الحل.');
    } finally {
      setUploadingSub(false);
    }
  };

  const handleSubmitHomework = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!submitTarget || !subFile) {
      onNotify('error', 'يرجى إرفاق صورة أو ملف PDF للحل.');
      return;
    }
    setSavingSub(true);
    try {
      const res = await apiRequest<{ submission: HomeworkSubmission }>(
        `/api/homework/${submitTarget.id}/submit`,
        {
          method: 'POST',
          body: JSON.stringify({
            fileUrl: subFile.url,
            fileName: subFile.fileName,
            mimeType: subFile.mimeType,
            note: subNote,
          }),
        },
      );
      onPostsChange(
        posts.map((p) =>
          p.id === submitTarget.id ? { ...p, mySubmission: res.submission } : p,
        ),
      );
      setSubmitTarget(null);
      setSubFile(null);
      setSubNote('');
      onNotify('success', 'تم تسليم الواجب للمعلم بنجاح!');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'تعذر تسليم الواجب.');
    } finally {
      setSavingSub(false);
    }
  };

  const isParent = user.role === 'parent';
  const isStudent = user.role === 'student';
  const isAdmin = user.role === 'school_admin';
  const isTeacher = user.role === 'teacher';
  const canSavePost = isAdmin || isStudent;
  const canCompose = isAdmin || isTeacher;

  return (
    <div className="space-y-5 page">
      {/* Filter Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="تصفية المنشورات"
          className="flex items-center gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800/80 overflow-x-auto max-w-full"
        >
          {(
            [
              { id: 'all', label: 'الكل' },
              { id: 'announcement', label: 'تبليغات' },
              { id: 'homework', label: 'واجبات' },
              ...(!isParent ? [{ id: 'saved' as const, label: 'المحفوظة' }] : []),
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filter === tab.id}
              onClick={() => setFilter(tab.id)}
              className={`btn min-h-[48px] px-4 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                filter === tab.id
                  ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {canCompose && onNavigateCompose && (
          <button
            type="button"
            onClick={onNavigateCompose}
            className="btn hidden sm:inline-flex min-h-[48px] px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold items-center justify-center transition-colors shadow-sm whitespace-nowrap shrink-0"
          >
            نشر تبليغ أو واجب
          </button>
        )}
      </div>

      {loading ? (
        <SkeletonFeed />
      ) : filteredPosts.length === 0 ? (
        <EmptyState
          icon={<Newspaper className="w-7 h-7" />}
          title={filter === 'saved' ? 'لا توجد منشورات محفوظة' : 'لا توجد منشورات حالياً'}
          description={
            filter === 'saved'
              ? 'يمكنك حفظ التبليغات والواجبات المهمة بالضغط على زر الحفظ للرجوع إليها سريعاً.'
              : 'ستظهر هنا أحدث التبليغات والواجبات المدرسية الموجهة لك فور نشرها.'
          }
          actionLabel={
            filter !== 'all'
              ? 'عرض جميع المنشورات'
              : canCompose && onNavigateCompose
                ? 'إنشاء أول منشور'
                : undefined
          }
          onAction={
            filter !== 'all'
              ? () => setFilter('all')
              : canCompose && onNavigateCompose
                ? onNavigateCompose
                : undefined
          }
        />
      ) : (
        <div className="space-y-4">
          {filteredPosts.map((post, idx) => {
            const isLong = post.body.length > 180;
            const expanded = Boolean(expandedIds[post.id]);
            const displayBody =
              isLong && !expanded ? `${post.body.slice(0, 180).trim()}...` : post.body;
            const canDelete = isAdmin || (isTeacher && post.authorId === user.id);
            const canManageChecklist =
              post.type === 'homework' &&
              (isAdmin || (isTeacher && post.authorId === user.id));

            const targetText =
              post.targetScope === 'school'
                ? 'كل المدرسة'
                : post.targetScope === 'class'
                  ? post.targetClassName || 'صف دراسي'
                  : `${post.targetClassName || ''} - ${post.targetSectionName || 'شعبة'}`;

            const sub = post.mySubmission;
            const statusText = !sub
              ? 'لم يُسلَّم'
              : sub.status === 'graded'
                ? 'تم التصحيح'
                : 'تم التسليم';

            return (
              <article
                key={post.id}
                style={{ '--i': idx } as React.CSSProperties}
                className="item rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 sm:p-6 shadow-sm space-y-4"
              >
                {/* Clean Typographic Metadata Header */}
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1 font-semibold text-blue-600 dark:text-blue-400">
                        {post.type === 'homework' ? (
                          <BookOpen className="w-3.5 h-3.5" />
                        ) : (
                          <Megaphone className="w-3.5 h-3.5" />
                        )}
                        {post.type === 'homework' ? 'واجب مدرسي' : 'تبليغ'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        {post.authorName}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{targetText}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{formatArabicDateTime(post.createdAt)}</span>
                    </div>

                    <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 leading-snug">
                      {post.title}
                    </h2>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {canSavePost && (
                      <button
                        type="button"
                        onClick={() => handleToggleSave(post)}
                        aria-label={post.isSaved ? 'إزالة من المحفوظات' : 'حفظ المنشور'}
                        className={`btn min-h-[48px] min-w-[48px] px-3 rounded-xl inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors ${
                          post.isSaved
                            ? 'bg-blue-50 dark:bg-blue-950 text-blue-600 dark:text-blue-400'
                            : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Bookmark
                          className={`w-4 h-4 ${post.isSaved ? 'fill-current' : ''}`}
                        />
                        <span className="hidden sm:inline">
                          {post.isSaved ? 'محفوظ' : 'حفظ'}
                        </span>
                      </button>
                    )}

                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(post)}
                        aria-label="حذف المنشور"
                        className="btn min-h-[48px] min-w-[48px] rounded-xl inline-flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/60 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {post.type === 'homework' && (post.subject || post.dueDate) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-amber-700 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/40 rounded-xl px-3.5 py-2.5">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                      {post.subject && <span>المادة: {post.subject}</span>}
                      {post.dueDate && (
                        <span className="inline-flex items-center gap-1.5 tabular-nums">
                          <CalendarClock className="w-3.5 h-3.5" />
                          موعد التسليم: {formatArabicDate(post.dueDate)}
                        </span>
                      )}
                    </div>
                    {(isStudent || isParent) && (
                      <span
                        className={`font-bold px-2.5 py-0.5 rounded-lg ${
                          !sub
                            ? 'bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200'
                            : sub.status === 'graded'
                              ? 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200'
                              : 'bg-blue-100 dark:bg-blue-900/60 text-blue-800 dark:text-blue-200'
                        }`}
                      >
                        {statusText}
                      </span>
                    )}
                  </div>
                )}

                <div className="text-sm sm:text-[15px] text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                  {displayBody}
                </div>

                {isLong && (
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedIds((prev) => ({ ...prev, [post.id]: !expanded }))
                    }
                    className="min-h-[40px] px-2 text-sm font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    {expanded ? 'عرض أقل' : 'عرض المزيد'}
                  </button>
                )}

                {post.images && post.images.length > 0 && (
                  <div
                    className={`grid gap-2.5 pt-1 ${
                      post.images.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                    }`}
                  >
                    {post.images.map((imgUrl, i) => (
                      <button
                        key={`${post.id}-img-${i}`}
                        type="button"
                        data-origin-card
                        onClick={() => setLightboxImage(imgUrl)}
                        className="rounded-xl overflow-hidden border border-slate-200/80 dark:border-slate-800 bg-slate-100 dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      >
                        <ImageWithFallback
                          src={imgUrl}
                          alt={`${post.title} - صورة ${i + 1}`}
                          className="w-full max-h-80 object-cover hover:scale-[1.01] transition-transform"
                        />
                      </button>
                    ))}
                  </div>
                )}

                {/* Student / Parent Homework Submission Status & Action */}
                {post.type === 'homework' && (isStudent || isParent) && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                    {sub && (
                      <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 text-xs space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                            تم تسليم: {sub.fileName}
                          </span>
                          <a
                            href={sub.fileUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-blue-600 dark:text-blue-400 font-bold inline-flex items-center gap-1 hover:underline"
                          >
                            <Download className="w-3.5 h-3.5" />
                            معاينة الحل
                          </a>
                        </div>
                        {sub.status === 'graded' && (
                          <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 p-2">
                            {sub.grade !== undefined && (
                              <span className="font-bold font-mono ml-2">
                                الدرجة: {sub.grade} / {sub.maxScore || 10}
                              </span>
                            )}
                            {sub.teacherNote && <span>ملاحظة المعلم: {sub.teacherNote}</span>}
                          </div>
                        )}
                      </div>
                    )}

                    {isStudent && (
                      <button
                        type="button"
                        onClick={() => {
                          setSubmitTarget(post);
                          setSubNote(sub?.note || '');
                          setSubFile(
                            sub
                              ? {
                                  url: sub.fileUrl,
                                  fileName: sub.fileName,
                                  mimeType: sub.mimeType,
                                }
                              : null,
                          );
                        }}
                        className="btn w-full min-h-[46px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2"
                      >
                        <Upload className="w-4 h-4" />
                        <span>{sub ? 'تحديث حل الواجب' : 'تسليم حل الواجب (صورة / PDF)'}</span>
                      </button>
                    )}
                  </div>
                )}

                {/* Admin & Teacher Management Actions */}
                {(isAdmin || isTeacher) && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-2">
                    {canManageChecklist && (
                      <button
                        type="button"
                        data-origin-card
                        onClick={() => setChecklistPost(post)}
                        className="btn min-h-[44px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <ListChecks className="w-4 h-4" />
                        <span>سوّى / ما سوّى</span>
                      </button>
                    )}
                    {post.type === 'homework' && (
                      <button
                        type="button"
                        onClick={() => setSubmissionsPost(post)}
                        className="btn min-h-[44px] px-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <ClipboardCheck className="w-4 h-4" />
                        <span>تسليمات الطلاب ({post.submissionsCount ?? 0})</span>
                      </button>
                    )}
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() =>
                          setReceiptTarget({
                            itemType: 'post',
                            itemId: post.id,
                            title: post.title,
                          })
                        }
                        className="btn min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <Eye className="w-4 h-4 text-emerald-600" />
                        <span>تأكيد القراءة والتذكير</span>
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Student Homework Submit BottomSheet */}
      <BottomSheet
        open={Boolean(submitTarget)}
        title={submitTarget ? `تسليم حل: ${submitTarget.title}` : ''}
        onClose={() => setSubmitTarget(null)}
      >
        <form onSubmit={(e) => void handleSubmitHomework(e)} className="space-y-4">
          <label className="btn w-full min-h-[56px] rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 flex items-center justify-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-200 cursor-pointer hover:border-blue-500">
            <Upload className="w-5 h-5 text-blue-600" />
            <span>
              {uploadingSub
                ? 'جاري رفع الحل...'
                : subFile
                  ? `ملف مرفق: ${subFile.fileName}`
                  : 'اختيار صورة الحل أو ملف PDF'}
            </span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              className="hidden"
              onChange={(e) => {
                void handlePickSolution(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>

          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-1">
              ملاحظة للمعلم (اختياري)
            </label>
            <textarea
              rows={3}
              value={subNote}
              onChange={(e) => setSubNote(e.target.value)}
              placeholder="اكتب أي توضيح حول حلك..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={savingSub || uploadingSub || !subFile}
            className="btn w-full min-h-[48px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold disabled:opacity-50"
          >
            {savingSub ? 'جاري التسليم...' : 'إرسال الحل الآن'}
          </button>
        </form>
      </BottomSheet>

      <HomeworkChecklistSheet
        post={checklistPost}
        onClose={() => setChecklistPost(null)}
        onNotify={onNotify}
        onSaved={() => {
          if (onRefreshPosts) void onRefreshPosts();
        }}
      />

      <HomeworkSubmissionsSheet
        post={submissionsPost}
        onClose={() => setSubmissionsPost(null)}
        onNotify={onNotify}
        onUpdated={async () => {
          if (onRefreshPosts) await onRefreshPosts();
        }}
      />

      <ReadReceiptsSheet
        target={receiptTarget}
        onClose={() => setReceiptTarget(null)}
        onNotify={onNotify}
      />

      {/* Lightbox Modal with Shared-Origin Expand/Collapse */}
      {lightboxAnim.rendered && lastLightImgRef.current && (
        <div
          className={`fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4 ${
            lightboxAnim.closing ? 'origin-backdrop-exit' : 'origin-backdrop'
          }`}
          onClick={lightboxAnim.requestClose}
          role="dialog"
          aria-modal="true"
        >
          <button
            type="button"
            onClick={lightboxAnim.requestClose}
            aria-label="إغلاق الصورة"
            className="absolute top-4 left-4 min-h-[44px] min-w-[44px] rounded-full bg-white/15 text-white flex items-center justify-center hover:bg-white/25"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lastLightImgRef.current}
            alt="معاينة الصورة"
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            style={lightboxAnim.style}
            className={`max-w-full max-h-[85vh] rounded-2xl object-contain ${
              lightboxAnim.closing ? 'origin-modal-exit' : 'origin-modal-enter'
            }`}
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="حذف المنشور"
        description={`هل أنت متأكد من حذف "${deleteTarget?.title || ''}"؟ لا يمكن التراجع عن هذا الإجراء.`}
        confirmLabel="حذف المنشور"
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
