import { AUTHOR } from '../utils/site.js';
import { useLang } from '../i18n/index.jsx';

export default function SiteFooter({ children }) {
  const { t, href } = useLang();
  return (
    <footer className="site-footer">
      {children && <p>{children}</p>}
      <p>
        {t('Made by')} <a href={AUTHOR.url} rel="me author">{AUTHOR.name}</a>
        <a href={AUTHOR.github} rel="me">GitHub</a>
        <a href={AUTHOR.linkedin} rel="me">LinkedIn</a>
      </p>
      <p>
        <a href={href('/rules')}>{t('Tiến Lên rules')}</a>
        <a href={href('/hokm/rules')}>{t('Hokm rules')}</a>
        <a href={href('/privacy')}>{t('Privacy')}</a>
        <a href={href('/terms')}>{t('Terms')}</a>
      </p>
    </footer>
  );
}
