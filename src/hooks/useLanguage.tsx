import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  detectInitialLanguage,
  saveLanguage,
  TRANSLATIONS,
  type AppLang,
  type TranslationStrings,
} from '../lib/i18n';

interface LanguageContextValue {
  lang: AppLang;
  isRtl: boolean;
  t: TranslationStrings;
  setLang: (next: AppLang) => void;
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: 'fr',
  isRtl: false,
  t: TRANSLATIONS.fr,
  setLang: () => {},
});

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<AppLang>(() => detectInitialLanguage());

  const setLang = useCallback((next: AppLang) => {
    setLangState(next);
    saveLanguage(next);
  }, []);

  useEffect(() => {
    const html = document.documentElement;
    html.lang = lang;
    html.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  const value = useMemo<LanguageContextValue>(
    () => ({
      lang,
      isRtl: lang === 'ar',
      t: TRANSLATIONS[lang],
      setLang,
    }),
    [lang, setLang]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
};

export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}
