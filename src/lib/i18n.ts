export type AppLang = 'fr' | 'ar' | 'en';

const STORAGE_KEY = 'mc_ui_lang_v1';

/**
 * Smart first-open language detection:
 * - Honors a manually saved user choice in Settings (fr / ar / en).
 * - Otherwise inspects device language (`navigator.language`).
 * - Special rule requested: if the device is set to Arabic, default to French ('fr')
 *   so medical terminology matches the curriculum; users can still switch to 'ar' manually.
 */
export function detectInitialLanguage(): AppLang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'fr' || saved === 'ar' || saved === 'en') return saved;
  } catch {
    // ignore storage errors
  }

  try {
    const navLang = (
      navigator.language ||
      (navigator.languages && navigator.languages[0]) ||
      'fr'
    ).toLowerCase();

    if (navLang.startsWith('ar')) return 'fr';
    if (navLang.startsWith('en')) return 'en';
    return 'fr';
  } catch {
    return 'fr';
  }
}

export function saveLanguage(lang: AppLang): void {
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // ignore
  }
}

export interface TranslationStrings {
  brandName: string;
  brandTagline: string;
  welcomePrefix: string;
  welcomeSubtitle: string;
  defaultStudentName: string;
  searchModulesPlaceholder: string;
  searchLessonsPlaceholder: string;
  navCours: string;
  navExercices: string;
  navPolycop: string;
  navAdmin: string;
  installApp: string;
  installAppIos: string;
  editName: string;
  sync: string;
  syncing: string;
  synced: string;
  settings: string;
  darkMode: string;
  lightMode: string;
  languageTitle: string;
  languageSubtitle: string;
  languageAutoNote: string;
  langFr: string;
  langAr: string;
  langEn: string;
  coursesCount: (n: number) => string;
  completedLabel: string;
  modulesSummary: (mods: number, total: number) => string;
  noModulesTitle: string;
  noModulesSearch: string;
  noS2Title: string;
  noS2Desc: string;
  backToS1: string;
  backToModules: string;
  lessonStatusDone: string;
  lessonStatusInProgress: string;
  lessonStatusNew: string;
  exercises: string;
  fullscreen: string;
  exitFullscreenHint: string;
  close: string;
  start: string;
  questionCount: string;
  questionFormat: string;
  formatMix: string;
  availableCount: (n: number) => string;
  newQuestionsLeft: (n: number) => string;
  allQuestionsSeen: string;
  repeatQuestionsEncouragement: string;
  noQuestionsForLesson: string;
  nextLesson: string;
  endLessonExercises: string;
  choosePhotoFromGallery: string;
  removePhoto: string;
  photoError: string;
  moreActions: string;
  skipIntro: string;
  continueStudy: string;
}

const FR: TranslationStrings = {
  brandName: 'Fermli',
  brandTagline: 'Ton cahier infirmier',
  welcomePrefix: 'Bienvenue',
  welcomeSubtitle: 'Choisis un module pour reprendre vite tes cours',
  defaultStudentName: 'Étudiant',
  searchModulesPlaceholder: 'Rechercher un module…',
  searchLessonsPlaceholder: 'Filtrer les cours…',
  navCours: 'Cours',
  navExercices: 'Exercices',
  navPolycop: 'Polycop',
  navAdmin: 'Admin',
  installApp: 'Installer l’app',
  installAppIos: 'Épingler (iOS)',
  editName: 'Modifier le nom',
  sync: 'Synchroniser',
  syncing: 'Synchro…',
  synced: 'À jour',
  settings: 'Réglages',
  darkMode: 'Mode sombre',
  lightMode: 'Mode clair',
  languageTitle: 'Langue de l’interface',
  languageSubtitle: 'Cours & QCM restent en français',
  languageAutoNote: 'Les appareils en arabe s’ouvrent en français par défaut.',
  langFr: 'Français',
  langAr: 'العربية',
  langEn: 'English',
  coursesCount: (n) => `${n} cours`,
  completedLabel: 'Terminé',
  modulesSummary: (mods, total) => `${mods} modules · ${total} cours`,
  noModulesTitle: 'Aucun module disponible.',
  noModulesSearch: 'Essayez un autre mot-clé ou abréviation.',
  noS2Title: 'Semestre 2 bientôt disponible',
  noS2Desc: 'Les modules du S2 apparaîtront ici dès leur publication.',
  backToS1: 'Voir S1',
  backToModules: 'Modules',
  lessonStatusDone: 'Lu',
  lessonStatusInProgress: 'En cours',
  lessonStatusNew: 'Nouveau',
  exercises: 'Exercices',
  fullscreen: 'Plein écran',
  exitFullscreenHint: 'Touchez X pour quitter',
  close: 'Fermer',
  start: 'Start',
  questionCount: 'Nombre',
  questionFormat: 'Format',
  formatMix: 'Mix',
  availableCount: (n) => `${n} q. dispo`,
  newQuestionsLeft: (n) => `${n} nouvelle${n > 1 ? 's' : ''} restante${n > 1 ? 's' : ''}`,
  allQuestionsSeen: 'Bravo ! Tu as déjà exploré toutes les questions.',
  repeatQuestionsEncouragement:
    'Bravo, tu as déjà bien avancé ! Quelques questions déjà vues reviendront pour réviser.',
  noQuestionsForLesson: 'Aucune question disponible pour ce cours.',
  nextLesson: 'Suivant',
  endLessonExercises: 'S’entraîner sur ce cours',
  choosePhotoFromGallery: 'Photo depuis la galerie',
  removePhoto: 'Retirer la photo',
  photoError: 'Impossible de charger cette image.',
  moreActions: 'Plus d’options',
  skipIntro: 'Passer',
  continueStudy: 'Reprendre',
};

const AR: TranslationStrings = {
  brandName: 'Fermli',
  brandTagline: 'دفترك التمريضي الذكي',
  welcomePrefix: 'مرحباً بك',
  welcomeSubtitle: 'اختار الموديل وبدأ القراية بسهولة وسرعة',
  defaultStudentName: 'تلميذ',
  searchModulesPlaceholder: 'قلب على موديل…',
  searchLessonsPlaceholder: 'قلب على درس…',
  navCours: 'الدروس',
  navExercices: 'التمارين',
  navPolycop: 'البوليكوب',
  navAdmin: 'الإدارة',
  installApp: 'تثبيت التطبيق',
  installAppIos: 'تثبيت (iPhone)',
  editName: 'تغيير الاسم',
  sync: 'تحديث',
  syncing: 'جاري التحديث…',
  synced: 'محدّث',
  settings: 'الإعدادات',
  darkMode: 'الوضع الليلي',
  lightMode: 'الوضع النهاري',
  languageTitle: 'لغة الواجهة',
  languageSubtitle: 'الدروس والتمارين كتبقى بالفرنسية',
  languageAutoNote: 'الأجهزة بالعربية كتفتح بالفرنسية تلقائياً.',
  langFr: 'Français',
  langAr: 'العربية',
  langEn: 'English',
  coursesCount: (n) => `${n} دروس`,
  completedLabel: 'مكتمل',
  modulesSummary: (mods, total) => `${mods} موديلات · ${total} درس`,
  noModulesTitle: 'ما كاين حتى موديل دابا.',
  noModulesSearch: 'جرّب كلمة أو اختصار آخر.',
  noS2Title: 'الدورة الثانية قريباً',
  noS2Desc: 'موديلات S2 غتبان هنا ملي تنشر.',
  backToS1: 'رجوع لـ S1',
  backToModules: 'الموديلات',
  lessonStatusDone: 'مقروء',
  lessonStatusInProgress: 'جاري',
  lessonStatusNew: 'جديد',
  exercises: 'تمارين',
  fullscreen: 'ملء الشاشة',
  exitFullscreenHint: 'ضغط على X باش تخرج',
  close: 'إغلاق',
  start: 'Start',
  questionCount: 'العدد',
  questionFormat: 'الصيغة',
  formatMix: 'Mix',
  availableCount: (n) => `${n} سؤال متوفر`,
  newQuestionsLeft: (n) => `${n} سؤال جديد باقي`,
  allQuestionsSeen: 'تبارك الله! شفتي الأسئلة كاملة.',
  repeatQuestionsEncouragement:
    'تبارك الله عليك، ديجا خدمتي بزاف! بعض الأسئلة غتكون معاودة غير باش تثبت المعلومة.',
  noQuestionsForLesson: 'ما كايناش أسئلة لهاد الدرس دابا.',
  nextLesson: 'التالي',
  endLessonExercises: 'تمارين على هاد الدرس',
  choosePhotoFromGallery: 'صورة من المكتبة',
  removePhoto: 'حذف الصورة',
  photoError: 'ما قدرناش نحملو هاد الصورة.',
  moreActions: 'خيارات أخرى',
  skipIntro: 'تخطي',
  continueStudy: 'متابعة',
};

const EN: TranslationStrings = {
  brandName: 'Fermli',
  brandTagline: 'Your nursing study notebook',
  welcomePrefix: 'Welcome',
  welcomeSubtitle: 'Pick a module to jump straight into your courses',
  defaultStudentName: 'Student',
  searchModulesPlaceholder: 'Search a module…',
  searchLessonsPlaceholder: 'Filter lessons…',
  navCours: 'Courses',
  navExercices: 'Practice',
  navPolycop: 'Print Pack',
  navAdmin: 'Admin',
  installApp: 'Install app',
  installAppIos: 'Pin to Home (iOS)',
  editName: 'Change name',
  sync: 'Sync',
  syncing: 'Syncing…',
  synced: 'Up to date',
  settings: 'Settings',
  darkMode: 'Dark mode',
  lightMode: 'Light mode',
  languageTitle: 'Interface language',
  languageSubtitle: 'Lessons & quizzes remain in French',
  languageAutoNote: 'Arabic devices default to French automatically.',
  langFr: 'Français',
  langAr: 'العربية',
  langEn: 'English',
  coursesCount: (n) => `${n} ${n === 1 ? 'lesson' : 'lessons'}`,
  completedLabel: 'Done',
  modulesSummary: (mods, total) => `${mods} modules · ${total} lessons`,
  noModulesTitle: 'No modules available yet.',
  noModulesSearch: 'Try another keyword or code.',
  noS2Title: 'Semester 2 coming soon',
  noS2Desc: 'S2 modules will appear here as soon as they are published.',
  backToS1: 'View S1',
  backToModules: 'Modules',
  lessonStatusDone: 'Read',
  lessonStatusInProgress: 'In progress',
  lessonStatusNew: 'New',
  exercises: 'Exercises',
  fullscreen: 'Fullscreen',
  exitFullscreenHint: 'Tap X to exit',
  close: 'Close',
  start: 'Start',
  questionCount: 'Count',
  questionFormat: 'Format',
  formatMix: 'Mix',
  availableCount: (n) => `${n} Q available`,
  newQuestionsLeft: (n) => `${n} new left`,
  allQuestionsSeen: 'Awesome! You’ve already seen every question.',
  repeatQuestionsEncouragement:
    'Great job practicing so much! A few questions will repeat to help you review.',
  noQuestionsForLesson: 'No questions available for this lesson yet.',
  nextLesson: 'Next',
  endLessonExercises: 'Practice this lesson',
  choosePhotoFromGallery: 'Choose photo from gallery',
  removePhoto: 'Remove photo',
  photoError: 'Could not load this image.',
  moreActions: 'More options',
  skipIntro: 'Skip',
  continueStudy: 'Continue',
};

export const TRANSLATIONS: Record<AppLang, TranslationStrings> = {
  fr: FR,
  ar: AR,
  en: EN,
};
