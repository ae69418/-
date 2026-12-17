import { Router } from 'express';
import type { Phase2ModuleDescriptor } from '../src/types/phase2.ts';

export const PHASE2_MODULES: Phase2ModuleDescriptor[] = [
  {
    key: 'teacher_parent_messaging',
    titleAr: 'الرسائل بين المعلم وولي الأمر',
    enabled: false,
    plannedEndpoints: ['/api/v2/messages/threads', '/api/v2/messages'],
  },
  {
    key: 'school_polls',
    titleAr: 'استطلاعات الرأي المدرسية',
    enabled: false,
    plannedEndpoints: ['/api/v2/polls', '/api/v2/polls/:id/vote'],
  },
  {
    key: 'report_card_pdf',
    titleAr: 'تصدير كشف الدرجات PDF',
    enabled: false,
    plannedEndpoints: ['/api/v2/reports/grades-pdf'],
  },
  {
    key: 'behavior_skills',
    titleAr: 'سجل السلوك والمهارات',
    enabled: false,
    plannedEndpoints: ['/api/v2/behavior'],
  },
  {
    key: 'file_library',
    titleAr: 'مكتبة الملفات التعليمية',
    enabled: false,
    plannedEndpoints: ['/api/v2/library'],
  },
  {
    key: 'tuition_fees',
    titleAr: 'الرسوم الدراسية والفواتير',
    enabled: false,
    plannedEndpoints: ['/api/v2/fees'],
  },
  {
    key: 'push_notifications',
    titleAr: 'إشعارات الموبايل الفورية (Push)',
    enabled: false,
    plannedEndpoints: ['/api/v2/push/subscribe'],
  },
];

export function createPhase2Router(): Router {
  const router = Router();

  router.get('/roadmap', (_req, res) => {
    res.json({
      phase: 2,
      ready: true,
      modules: PHASE2_MODULES,
    });
  });

  router.all('*', (_req, res) => {
    res.status(501).json({
      error: 'هذه الوحدة مهيأة للمرحلة الثانية ولم يتم تفعيلها بعد.',
      phase: 2,
    });
  });

  return router;
}
