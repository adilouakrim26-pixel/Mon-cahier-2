export type ContentType = 'pdf' | 'summary' | 'markdown';
export type QuestionType = 'QCU' | 'QCM';
export type Difficulty = 'Facile' | 'Moyen' | 'Difficile';
export type QuestionSource = 'json' | 'ai' | 'builtin';
export type AttemptSource = 'ai' | 'bank' | 'exam';

export type NavTab = 'modules' | 'polycops' | 'qcm' | 'admin';
export type LayoutMode = 'list' | 'grid';

export interface CourseModule {
  id: string;
  code: string;
  title: string;
  shortTitle?: string;
  subtitle?: string;
  artworkKey?: string;
  keywords: string[];
  sortOrder: number;
  semester?: 'S1' | 'S2';
  visibility?: string;
}

export interface Lesson {
  id: string;
  moduleId: string;
  moduleTitle?: string;
  title: string;
  fileName?: string;
  contentType: ContentType;
  summaryText?: string;
  driveUrl?: string;
  pageCount?: number;
  chunkCount?: number;
  sizeBytes?: number;
  sourceType?: string;
  keywords: string[];
  manualTitle?: boolean;
  sortOrder?: number;
  visibility?: string;
  createdAt?: unknown;
  debugFieldKeys?: string[];
}

export interface Question {
  id: string;
  moduleId: string;
  moduleTitle?: string;
  lessonId?: string;
  lessonTitle?: string;
  questionType: QuestionType;
  difficulty: Difficulty;
  prompt: string;
  options: string[];
  correctIndices: number[];
  explanation?: string;
  source?: QuestionSource;
  createdBy?: string;
  createdAt?: unknown;
  visibility?: string;
}

export interface QuizDef {
  id: string;
  title: string;
  moduleId?: string;
  moduleTitle?: string;
  lessonId?: string;
  lessonTitle?: string;
  questionType?: string;
  difficulty?: string;
  questionCount: number;
  source?: string;
  questionIds: string[];
  visibility?: string;
}

export interface ExamDef {
  id: string;
  title: string;
  moduleId?: string;
  moduleTitle?: string;
  durationMinutes: number;
  questionCount: number;
  scheduledAtMs?: number;
  status?: string;
  questionIds: string[];
  visibility?: string;
}

export interface UserProfile {
  userId: string;
  displayName: string;
  initials: string;
  email: string;
  track: string;
  completedLessonIds: string[];
  lastDevice?: string;
  devices?: string[];
  totalTimeSec?: number;
  quizCount?: number;
  lastActiveAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AttemptRecord {
  id: string;
  quizId: string;
  title: string;
  moduleId?: string;
  lessonId?: string;
  score: number;
  total: number;
  source: AttemptSource;
  createdAt?: unknown;
}

export type SharedQuizScope = 'lesson' | 'module_exam';

export interface SharedQuizRecord {
  id: string;
  scope: SharedQuizScope;
  moduleId: string;
  moduleTitle?: string;
  lessonId?: string;
  lessonTitle?: string;
  lessonIds: string[];
  format: 'QCU' | 'QCM' | 'Mixte';
  questionIds: string[];
  questionCount: number;
  creatorUid: string;
  creatorName: string;
  createdAt?: unknown;
  visibility?: string;
}

export interface ActiveQuizSession {
  id: string;
  title: string;
  subtitle?: string;
  moduleId?: string;
  lessonId?: string;
  lessonIds?: string[];
  sharedQuizId?: string;
  isModuleExam?: boolean;
  source: AttemptSource;
  isMockExam: boolean;
  isMistakeReview?: boolean;
  initialIdkIds?: string[];
  durationMinutes?: number;
  questions: Question[];
  startedAtMs: number;
}

export interface ParsedExplanationItem {
  letter?: string;
  isTrue?: boolean;
  statusLabel?: string;
  french: string;
  arabic?: string;
}

export interface ParsedExplanation {
  items: ParsedExplanationItem[];
  frenchBody: string;
  arabicTip: string;
}

export interface AppConfigSync {
  questionsVersion?: number;
  metadataVersion?: number;
  visibility?: string;
  updatedAt?: unknown;
}
