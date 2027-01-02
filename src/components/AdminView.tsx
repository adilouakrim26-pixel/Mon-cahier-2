import React, { useMemo, useState } from 'react';
import {
  FolderOpen,
  PlusCircle,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import type { CourseModule, ExamDef, Lesson, Question, QuizDef } from '../types';
import type { AiGeneratorState } from '../lib/aiGenerator';
import { AdminAddTab } from './admin/AdminAddTab';
import { AdminManageTab } from './admin/AdminManageTab';
import { AdminUsersTab } from './admin/AdminUsersTab';
import { AdminAiTab } from './admin/AdminAiTab';

type AdminSubTab = 'ajouter' | 'gerer' | 'utilisateurs' | 'ia';

interface AdminViewProps {
  adminEmail: string;
  adminUid: string;
  modules: CourseModule[];
  lessons: Lesson[];
  questions: Question[];
  quizzes: QuizDef[];
  exams: ExamDef[];
  studentCount: number | null;
  questionsVersion?: number;
  isOnline: boolean;
  aiState: AiGeneratorState;
  aiRunning: boolean;
  onToggleAiSetting: (key: 'nightlyEnabled' | 'appOpenEnabled' | 'all') => void;
  onRunManualAi: (targetLessonId?: string) => void;
  onImportSuccess: () => Promise<void>;
}

export const AdminView: React.FC<AdminViewProps> = ({
  adminEmail,
  adminUid,
  modules,
  lessons,
  questions,
  exams,
  studentCount,
  isOnline,
  aiState,
  aiRunning,
  onToggleAiSetting,
  onRunManualAi,
  onImportSuccess,
}) => {
  const [adminTab, setAdminTab] = useState<AdminSubTab>('ajouter');

  const actor = useMemo(
    () => ({ uid: adminUid || adminEmail, email: adminEmail }),
    [adminUid, adminEmail]
  );

  const heroKpis = [
    { label: 'Modules', value: modules.length },
    { label: 'Cours', value: lessons.length },
    { label: 'Exercices', value: questions.length },
    { label: 'Inscrits', value: studentCount ?? '—' },
  ];

  const tabs: Array<{
    id: AdminSubTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'ajouter', label: 'Ajouter', icon: PlusCircle },
    { id: 'gerer', label: 'Gérer', icon: FolderOpen },
    { id: 'utilisateurs', label: 'Utilisateurs', icon: Users },
    { id: 'ia', label: 'IA', icon: Sparkles },
  ];

  return (
    <div className="space-y-4 mc-animate-in">
      {/* Sleek Emerald Hero Header */}
      <section className="rounded-[28px] border border-[#D4AF6A]/28 bg-[#062C21] p-5 text-[#FFFEFA] shadow-md sm:p-6">
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F2D79A]">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          <span className="truncate">{adminEmail}</span>
        </div>

        <h1 className="mt-1 font-editorial text-[26px] font-bold tracking-tight sm:text-[30px]">
          Administration
        </h1>

        <div className="mt-4 grid grid-cols-4 gap-2">
          {heroKpis.map((kpi) => (
            <div
              key={kpi.label}
              className="rounded-2xl border border-white/12 bg-white/8 px-2 py-2.5 text-center backdrop-blur-sm"
            >
              <p className="font-editorial text-lg font-bold leading-none text-[#FFFEFA] sm:text-2xl tabular-nums">
                {kpi.value}
              </p>
              <p className="mt-1 text-[10.5px] font-medium text-[#E1EFE7]/82 sm:text-[11px]">
                {kpi.label}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Clean 4-Tab Liquid Glass Segmented Bar */}
      <div className="liquid-sheet grid grid-cols-4 gap-1 rounded-[22px] p-1">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = adminTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setAdminTab(tab.id)}
              className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-[16px] px-1 text-[11px] font-bold transition whitespace-nowrap sm:flex-row sm:gap-1.5 sm:text-xs ${
                active
                  ? 'bg-[var(--primary)] text-[var(--on-primary)] shadow-sm'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab 1: Ajouter */}
      {adminTab === 'ajouter' && (
        <AdminAddTab
          adminUid={adminUid}
          adminEmail={adminEmail}
          modules={modules}
          lessons={lessons}
          questions={questions}
          exams={exams}
          onRefreshData={onImportSuccess}
        />
      )}

      {/* Tab 2: Gérer */}
      {adminTab === 'gerer' && (
        <AdminManageTab
          adminUid={adminUid}
          adminEmail={adminEmail}
          modules={modules}
          lessons={lessons}
          questions={questions}
          isOnline={isOnline}
          onRefreshData={onImportSuccess}
        />
      )}

      {/* Tab 3: Utilisateurs */}
      {adminTab === 'utilisateurs' && <AdminUsersTab actor={actor} />}

      {/* Tab 4: IA */}
      {adminTab === 'ia' && (
        <AdminAiTab
          actor={actor}
          modules={modules}
          lessons={lessons}
          questions={questions}
          isOnline={isOnline}
          aiState={aiState}
          aiRunning={aiRunning}
          onToggleAutoAi={() => onToggleAiSetting('all')}
          onRunManualAi={onRunManualAi}
          onRefreshData={onImportSuccess}
        />
      )}
    </div>
  );
};
