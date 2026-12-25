import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { loadBook, showNumber, translate } from './books.js';
import { LANGS, splitPath, isPublicPath, langFromUrl, localePath } from './routes.js';

const STORAGE_KEY = 'tienlen-lang';
const LangContext = createContext(null);

function saveLang(lang) {
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    return;
  }
}

export function pickLang(pathname) {
  const fromUrl = langFromUrl(pathname);
  if (fromUrl) return fromUrl;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (LANGS[saved]) return saved;
  } catch {
    return 'en';
  }
  const wanted = navigator.language?.toLowerCase().split('-')[0];
  return LANGS[wanted] ? wanted : 'en';
}

export function markPage(lang) {
  document.documentElement.lang = lang;
  document.documentElement.dir = LANGS[lang].dir;
}

export function LanguageProvider({ pathname = window.location.pathname, children }) {
  const [lang, setLangState] = useState(() => pickLang(pathname));
  const { path } = splitPath(pathname);

  const setLang = useCallback(async (next) => {
    saveLang(next);
    const { path } = splitPath(window.location.pathname);
    if (isPublicPath(path)) {
      window.location.assign(localePath(path, next) + window.location.search + window.location.hash);
      return;
    }
    await loadBook(next);
    setLangState(next);
  }, []);

  useEffect(() => {
    const fromUrl = langFromUrl(pathname);
    if (fromUrl) saveLang(fromUrl);
  }, [pathname]);

  useEffect(() => markPage(lang), [lang]);

  const value = useMemo(() => ({
    lang,
    setLang,
    locale: LANGS[lang].locale,
    t: (text, vars) => translate(lang, text, vars),
    num: (value) => showNumber(lang, value),
    href: (target) => localePath(target, lang),
    path,
  }), [lang, setLang, path]);

  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export function useLang() {
  return useContext(LangContext);
}
