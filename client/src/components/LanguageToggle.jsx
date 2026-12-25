import { useLang } from '../i18n/index.jsx';
import { LANGS, localePath } from '../i18n/routes.js';
import Caret from './Caret.jsx';
import { useDropdown } from './useDropdown.js';

function LangLink({ code, className, children }) {
  const { lang, setLang, path } = useLang();
  return (
    <a
      className={className}
      href={localePath(path, code)}
      hrefLang={code}
      lang={code}
      aria-label={LANGS[code].name}
      aria-current={code === lang ? 'true' : undefined}
      onClick={(e) => {
        e.preventDefault();
        setLang(code);
      }}
    >
      {children}
    </a>
  );
}

export function LanguageRow() {
  const { lang } = useLang();
  return (
    <span className="lang-toggle nav-lang" dir="ltr">
      {Object.keys(LANGS).map((code) => (
        <LangLink key={code} code={code} className={code === lang ? 'lang-on' : ''}>{LANGS[code].short}</LangLink>
      ))}
    </span>
  );
}

export function LanguageMenu() {
  const { lang, t } = useLang();
  const { open, setOpen, ref } = useDropdown();
  return (
    <div className="nav-user" ref={ref}>
      <button type="button" className="nav-link nav-more-btn" aria-expanded={open} aria-label={t('Change language')} onClick={() => setOpen(!open)}>
        {LANGS[lang].short}
        <Caret open={open} />
      </button>
      <ul className="nav-menu nav-menu-langs" hidden={!open}>
        {Object.entries(LANGS).map(([code, { name }]) => (
          <li key={code}><LangLink code={code} className={`nav-menu-item ${code === lang ? 'nav-item-on' : ''}`}>{name}</LangLink></li>
        ))}
      </ul>
    </div>
  );
}
