import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { LazyMotion, MotionConfig, domAnimation, m } from 'framer-motion';
import {
  Images, ArrowDownToLine, ArrowRight, ArrowUpRight, AudioLines, Disc3, Github,
  HardDriveDownload, Monitor, Moon, Server, ShieldCheck, Smartphone, Sun, Terminal,
} from 'lucide-react';
import appIcon from '../../assets/icon.svg';
import { copy } from './copy';
import { Gallery } from './Gallery';
import { screenshots, setup } from './screenshots';
import './styles.css';

const project = 'https://github.com/Steper158X/kanso';
const releases = project + '/releases';
const themeQuery = '(prefers-color-scheme: dark)';
const root = document.documentElement;
const platforms = [['Windows', Monitor], ['Linux', Terminal], ['Android', Smartphone]];
const featureIcons = [Server, HardDriveDownload, AudioLines, ShieldCheck];
const ease = [0.22, 1, 0.36, 1];
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const getReducedMotion = () => reducedMotion.matches;

function subscribeToReducedMotion(update) {
  reducedMotion.addEventListener('change', update);
  return () => reducedMotion.removeEventListener('change', update);
}

function storePreference(name, value) {
  try {
    localStorage.setItem('kanso.site.' + name, value);
  } catch {
    // Keep the control usable when storage is blocked.
  }
}

function usePreferences() {
  const [language, setLanguage] = useState(root.lang);
  const [theme, setTheme] = useState(root.dataset.theme);
  const [themeLocked, setThemeLocked] = useState(() => {
    try {
      return ['light', 'dark'].includes(localStorage.getItem('kanso.site.theme'));
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (themeLocked) return;
    const media = matchMedia(themeQuery);
    const sync = () => setTheme(media.matches ? 'dark' : 'light');
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, [themeLocked]);

  function changeLanguage(next) {
    root.lang = next;
    storePreference('language', next);
    setLanguage(next);
  }

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark';
    root.dataset.theme = next;
    setThemeLocked(true);
    storePreference('theme', next);
    setTheme(next);
  }

  useEffect(() => {
    root.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    document.title = copy[language].title;
    document.querySelector('meta[name="description"]').content = copy[language].description;
  }, [language]);

  return { language, theme, changeLanguage, toggleTheme };
}

function Brand() {
  return <a className="brand" href="#top"><img src={appIcon} alt="" width="34" height="34" />Kanso</a>;
}

function Header({ t, language, theme, changeLanguage, toggleTheme }) {
  const headerRef = useRef(null);

  useLayoutEffect(() => {
    const header = headerRef.current;
    const syncHeight = () => root.style.setProperty('--header-height', header.offsetHeight + 'px');
    const observer = new ResizeObserver(syncHeight);
    syncHeight();
    observer.observe(header);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--header-height');
    };
  }, []);

  return (
    <header className="site-header" ref={headerRef}>
      <div className="shell masthead">
        <Brand />
        <nav className="site-nav" aria-label={t.navigation}>
          <a href="#features">{t.featuresLink}</a>
          <a href="#screenshots">{t.galleryLink}</a>
          <a href="#download">{t.downloadLink}</a>
        </nav>
        <div className="preferences" role="group" aria-label={t.controls}>
          <a className="repo" href={project} aria-label="GitHub"><Github size={19} /></a>
          <div className="languages" role="group" aria-label={t.language}>
            <button type="button" lang="en" aria-label="EN (English)" aria-pressed={language === 'en'} onClick={() => changeLanguage('en')}>EN</button>
            <button type="button" lang="th" aria-label="ภาษาไทย" aria-pressed={language === 'th'} onClick={() => changeLanguage('th')}>ไทย</button>
          </div>
          <button className="theme-switch" type="button" aria-label={t.darkMode} aria-pressed={theme === 'dark'} title={t.darkMode} onClick={toggleTheme}>
            {theme === 'dark' ? <Moon size={18} aria-hidden="true" /> : <Sun size={19} aria-hidden="true" />}
          </button>
        </div>
      </div>
    </header>
  );
}

function PlatformList({ t }) {
  return (
    <div className="platforms">

      <ul role="list" aria-label={t.platforms}>
        {platforms.map(([name, Icon]) => <li key={name}><Icon size={15} aria-hidden="true" />{name}</li>)}
      </ul>
    </div>
  );
}

function Hero({ t, language, theme, reduced }) {
  const library = theme === 'light' ? 'light' : 'home';
  const enter = (delay, y = 12) => reduced ? {} : {
    initial: { opacity: 0, y },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.65, delay, ease },
  };

  return (
    <section className="hero" aria-labelledby="hero-heading">
      <svg className="birds" aria-hidden="true" viewBox="0 0 170 80">
        {[[10,40,.7],[54,23,1],[90,38,.5],[118,14,.65],[147,6,.4],[37,62,.46]].map(([x,y,k]) =>
          <path key={x} transform={`translate(${x} ${y}) scale(${k}) rotate(-12)`} fill="currentColor" d="M0 0Q9 0 13 6Q17 1 26 2Q17 3 13 9Q8 3 0 0" />)}
      </svg>
      <m.div className="hero-copy shell" {...enter(0)}>
        <p className="eyebrow"><AudioLines size={19} aria-hidden="true" />{t.eyebrow}</p>
        <h1 id="hero-heading">{t.heroFirst}{' '}<span>{t.heroSecond}</span></h1>
        <p className="hero-description">{t.heroBody}</p>
        <div className="actions">
          <a className="button button-primary" href="#download"><ArrowDownToLine size={18} aria-hidden="true" />{t.getKanso}</a>
          <a className="button button-text" href="#screenshots"><Images size={17} aria-hidden="true" />{t.seeKanso}</a>
        </div>
        <PlatformList t={t} />
      </m.div>
      <m.figure className="hero-art" {...enter(0.12, 24)}>
        <img src={screenshots[language][library]} alt={t.gallery[library].alt} width="1280" height="800" fetchPriority="high" />
      </m.figure>
    </section>
  );
}

function Features({ t, reduced }) {
  return (
    <section className="shell section features" id="features" aria-labelledby="features-heading">
      <div className="section-intro">
        <p className="eyebrow section-mark">{t.featureLabel}</p>
        <h2 id="features-heading">{t.featureHeading}</h2>
        <p>{t.featureIntro}</p>
      </div>
      <div className="feature-grid">
        {t.features.map(({ title, body }, index) => {
          const Icon = featureIcons[index];
          return (
            <m.article className="feature" key={index}
              initial={reduced ? false : { opacity: 0.75, y: 13 }}
              whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.35 }}
              transition={{ duration: reduced ? 0 : 0.5, delay: reduced ? 0 : index * 0.07, ease }}>
              <div className="feature-top" aria-hidden="true"><span className="feature-icon"><Icon size={23} strokeWidth={1.7} /></span><div className="wave">{Array.from({length: 42}, (_, i) => <i key={i} style={{height: (12 + 80 * Math.sin((i + index * 7) / 8) ** 2 * Math.cos(i * 3.9) ** 2) + '%'}} />)}</div></div>
              <h3>{title}</h3>
              <p>{body}</p>
            </m.article>
          );
        })}
      </div>
    </section>
  );
}

function GettingStarted({ t, language }) {
  return (
    <section className="shell section guide" id="setup" aria-labelledby="guide-heading">
      <div className="section-intro">
        <p className="eyebrow section-mark">{t.guideLabel}</p>
        <h2 id="guide-heading">{t.guideHeading}</h2>
        <p>{t.guideIntro}</p>
        <a className="guide-link" href="https://www.navidrome.org/docs/installation/">
          {t.serverLink}<ArrowUpRight size={16} aria-hidden="true" />
        </a>
      </div>
      <div className="guide-layout">
        <div>
          <h3><a className="guide-link" href={releases + '/latest'}>{t.installerHeading}<ArrowUpRight size={19} aria-hidden="true" /></a></h3>
          <dl>
            {platforms.map(([name, Icon]) => (
              <div key={name}>
                <dt><Icon size={17} aria-hidden="true" />{name}</dt>
                <dd>{t.installers[name]}</dd>
              </div>
            ))}
          </dl>
          <h3>{t.connectHeading}</h3>
          <p>{t.connectBody}</p>
        </div>
        <img src={setup[language]} alt={t.setupAlt} width="1280" height="800" loading="lazy" />
      </div>
    </section>
  );
}

function Download({ t, reduced }) {
  return (
    <section className="shell section download-section" id="download" aria-labelledby="download-heading">
      <div className="download-card">
        <div className="download-record" aria-hidden="true">
          <m.div initial={reduced ? false : { rotate: -95 }} whileInView={{ rotate: 0 }}
            viewport={{ once: true, amount: 0.2 }} transition={{ duration: reduced ? 0 : 1.35, ease }}>
            <Disc3 strokeWidth={0.35} />
          </m.div>
        </div>
        <div className="download-copy">
          <p className="eyebrow">{t.downloadLabel}</p>
          <h2 id="download-heading">{t.downloadHeading}</h2>
          <p>{t.downloadBody}</p>
          <div className="actions">
            <a className="button button-primary" href={releases + '/latest'}><ArrowDownToLine size={18} aria-hidden="true" />{t.getKanso}</a>
            <a className="button button-text" href={releases}>{t.releases}<ArrowUpRight size={16} aria-hidden="true" /></a>
          </div>
          <a className="guide-link" href="#setup">{t.installerHeading}<ArrowRight size={16} aria-hidden="true" /></a>
        </div>
      </div>
    </section>
  );
}

function Footer({ t }) {
  return (
    <footer className="site-footer">
      <div className="shell footer-row">
        <Brand />
        <div className="footer-links">
          <a href={project}><Github size={16} aria-hidden="true" />{t.github}<ArrowUpRight size={13} aria-hidden="true" /></a>
          <a href={project + '/blob/main/LICENSE'}>Apache 2.0<ArrowRight size={14} aria-hidden="true" /></a>
        </div>
      </div>
    </footer>
  );
}

function App() {
  const preferences = usePreferences();
  const reduced = useSyncExternalStore(subscribeToReducedMotion, getReducedMotion);
  const t = copy[preferences.language];
  return (
    <MotionConfig reducedMotion={reduced ? 'always' : 'never'}>
      <LazyMotion features={domAnimation} strict>
        <a href="#main" className="skip-link">{t.skip}</a>
        <Header t={t} {...preferences} />
        <main id="main" tabIndex={-1}>
          <Hero t={t} language={preferences.language} theme={preferences.theme} reduced={reduced} />
          <Features t={t} reduced={reduced} />
          <Gallery t={t} language={preferences.language} reduced={reduced} />
          <GettingStarted t={t} language={preferences.language} />
          <Download t={t} reduced={reduced} />
        </main>
        <Footer t={t} />
      </LazyMotion>
    </MotionConfig>
  );
}

const favicon = document.createElement('link');
favicon.rel = 'icon';
favicon.type = 'image/svg+xml';
favicon.href = appIcon;
document.head.append(favicon);
createRoot(document.getElementById('root')).render(<App />);
