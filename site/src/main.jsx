import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { LazyMotion, MotionConfig, domAnimation, m, useReducedMotion } from 'framer-motion';
import {
  ArrowDown, ArrowDownToLine, ArrowRight, ArrowUpRight, AudioLines, Disc3, Github,
  HardDriveDownload, LibraryBig, Monitor, Moon, Server, Settings2, ShieldCheck,
  Smartphone, Sun, Terminal,
} from 'lucide-react';
import appIcon from '../../assets/icon.svg';
import { copy } from './copy';
import { screenshots } from './screenshots';
import './styles.css';

const project = 'https://github.com/Steper158X/kanso';
const releases = project + '/releases';
const themeQuery = '(prefers-color-scheme: dark)';
const root = document.documentElement;
const platforms = [['Windows', Monitor], ['Linux', Terminal], ['Android', Smartphone]];
const featureIcons = [Server, HardDriveDownload, AudioLines, ShieldCheck];
const galleryViews = [['home', LibraryBig], ['playing', Disc3], ['settings', Settings2]];
const ease = [0.22, 1, 0.36, 1];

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
  return (
    <header className="site-header" id="top">
      <div className="shell masthead">
        <Brand />
        <nav className="site-nav" aria-label={t.navigation}>
          <a href="#features">{t.featuresLink}</a>
          <a href="#screenshots">{t.galleryLink}</a>
          <a href="#download">{t.downloadLink}</a>
        </nav>
        <div className="preferences" role="group" aria-label={t.controls}>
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

function PlatformList({ t, labelled = false }) {
  return (
    <div className="platforms">
      {labelled && <span className="platform-label">{t.platforms}</span>}
      <ul role="list" aria-label={t.platforms}>
        {platforms.map(([name, Icon]) => <li key={name}><Icon size={15} aria-hidden="true" />{name}</li>)}
      </ul>
    </div>
  );
}

function Hero({ t, language }) {
  const reduced = useReducedMotion();
  const enter = (delay, y = 12) => reduced ? {} : {
    initial: { opacity: 0, y },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.65, delay, ease },
  };

  return (
    <section className="hero shell" aria-labelledby="hero-heading">
      <m.div className="hero-copy" {...enter(0)}>
        <p className="eyebrow"><span className="signal" aria-hidden="true" />{t.eyebrow}</p>
        <h1 id="hero-heading">{t.heroFirst}<br /><span>{t.heroSecond}</span></h1>
        <p className="hero-description">{t.heroBody}</p>
        <div className="actions">
          <a className="button button-primary" href="#download"><ArrowDownToLine size={18} aria-hidden="true" />{t.getKanso}</a>
          <a className="button button-text" href="#screenshots">{t.seeKanso}<ArrowDown size={16} aria-hidden="true" /></a>
        </div>
        <PlatformList t={t} labelled />
      </m.div>
      <m.figure className="hero-art" {...enter(0.1, 17)}>
        <div className="art-pattern" aria-hidden="true" />
        <figcaption className="art-label"><span><AudioLines size={16} aria-hidden="true" />{t.heroLabel}</span><span className="art-index" aria-hidden="true">A / 01</span></figcaption>
        <div className="hero-screen">
          <img src={screenshots[language].playing} alt={t.heroAlt} width="1280" height="800" fetchPriority="high" />
        </div>
        <div className="art-footer" aria-hidden="true"><span>33⅓ RPM</span><div /><Disc3 size={21} /></div>
      </m.figure>
    </section>
  );
}

function Features({ t }) {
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
            <article className="feature" key={index}>
              <div className="feature-top" aria-hidden="true"><span className="feature-icon"><Icon size={23} strokeWidth={1.7} /></span><span>0{index + 1}</span></div>
              <h3>{title}</h3>
              <p>{body}</p>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function Gallery({ t, language }) {
  const [active, setActive] = useState('home');
  const reduced = useReducedMotion();
  const item = t.gallery[active];

  return (
    <section className="gallery-section" id="screenshots" aria-labelledby="gallery-heading">
      <div className="shell section gallery">
        <div className="section-intro">
          <p className="eyebrow section-mark">{t.galleryLabel}</p>
          <h2 id="gallery-heading">{t.galleryHeading}</h2>
          <p>{t.galleryIntro}</p>
        </div>
        <div className="gallery-controls" role="group" aria-label={t.galleryViews}>
          {galleryViews.map(([view, Icon]) => (
            <button type="button" aria-pressed={active === view} key={view} onClick={() => setActive(view)}>
              <Icon size={17} aria-hidden="true" />{t.gallery[view].name}
            </button>
          ))}
        </div>
        <figure className="gallery-frame">
          <div className="gallery-image">
            <m.img key={language + active} src={screenshots[language][active]} alt={item.alt} width="1280" height="800"
              loading={active === 'home' ? 'lazy' : 'eager'} initial={reduced ? false : { opacity: 0.45 }}
              animate={{ opacity: 1 }} transition={{ duration: 0.3, ease }} />
          </div>
          <figcaption className="gallery-caption" aria-live="polite">
            <span><strong>{item.title}</strong> {item.body}</span>
            <span className="gallery-count" aria-hidden="true">0{galleryViews.findIndex(([view]) => view === active) + 1} / 03</span>
          </figcaption>
        </figure>
      </div>
    </section>
  );
}

function Download({ t }) {
  return (
    <section className="shell section download-section" id="download" aria-labelledby="download-heading">
      <div className="download-card">
        <div className="download-record" aria-hidden="true"><Disc3 strokeWidth={0.35} /></div>
        <div className="download-copy">
          <p className="eyebrow">{t.downloadLabel}</p>
          <h2 id="download-heading">{t.downloadHeading}</h2>
          <p>{t.downloadBody}</p>
          <div className="actions">
            <a className="button download-primary" href={releases + '/latest'}><ArrowDownToLine size={18} aria-hidden="true" />{t.getKanso}</a>
            <a className="button button-text" href={releases}>{t.releases}<ArrowUpRight size={16} aria-hidden="true" /></a>
          </div>
          <PlatformList t={t} />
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
  const t = copy[preferences.language];
  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={domAnimation} strict>
        <a href="#main" className="skip-link">{t.skip}</a>
        <Header t={t} {...preferences} />
        <main id="main" tabIndex={-1}>
          <Hero t={t} language={preferences.language} />
          <Features t={t} />
          <Gallery t={t} language={preferences.language} />
          <Download t={t} />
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
