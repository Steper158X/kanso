import { useEffect, useRef, useState } from 'react';
import { animate, AnimatePresence, m, useInView, useIsPresent, useMotionValue } from 'framer-motion';
import { Album, ChevronLeft, ChevronRight, Disc3, Layers, Maximize2, Moon, Pause, Play, Settings2, SquareStack, Sun } from 'lucide-react';
import { screenshots } from './screenshots';

const views = [
  ['home', Moon], ['light', Sun], ['glass', Layers], ['album', Album],
  ['playing', Disc3], ['tilt', SquareStack], ['cover', Maximize2], ['settings', Settings2],
];
const slideSeconds = 6.5;
const wrap = (index) => (index + views.length) % views.length;
const formatNumber = (index) => String(index).padStart(2, '0');

function usePageVisibility() {
  const [visible, setVisible] = useState(() => !document.hidden);
  useEffect(() => {
    const update = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', update);
    update();
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  return visible;
}

function GallerySlide({ src, alt, reduced }) {
  const present = useIsPresent();

  return (
    <m.img src={src} alt={alt} width="1280" height="800" loading="lazy" aria-hidden={!present || undefined}
      initial={reduced ? false : { opacity: 0, scale: 1.025 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: reduced ? 1 : 0 }}
      transition={{ duration: reduced ? 0 : 0.4, ease: [0.22, 1, 0.36, 1] }} />
  );
}

export function Gallery({ t, language, reduced }) {
  const [index, setIndex] = useState(0);
  const [autoplayOverride, setAutoplayOverride] = useState(null);
  const [hovered, setHovered] = useState(false);
  const image = useRef(null);
  const inView = useInView(image, { amount: 0.5 });
  const pageVisible = usePageVisibility();
  const progress = useMotionValue(0);
  const autoplay = autoplayOverride ?? !reduced;
  const running = autoplay && inView && pageVisible && !hovered;
  const [active] = views[index];
  const item = t.gallery[active];

  useEffect(() => {
    if (!inView) return;
    const [next] = views[wrap(index + 1)];
    new Image().src = screenshots[language][next];
  }, [inView, language, index]);

  useEffect(() => {
    if (!running) return;
    const clock = animate(progress, 1, {
      duration: Math.max(0.01, (1 - progress.get()) * slideSeconds),
      ease: 'linear',
      onComplete() {
        progress.jump(0);
        setIndex((current) => wrap(current + 1));
      },
    });
    return () => clock.stop();
  }, [running, index, progress]);

  function select(next) {
    setAutoplayOverride(false);
    progress.jump(0);
    setIndex(wrap(next));
  }

  function pauseForKeyboard(event) {
    if (!event.currentTarget.contains(event.relatedTarget) && event.target.matches(':focus-visible')) {
      setAutoplayOverride(false);
    }
  }

  return (
    <section className="gallery-section" id="screenshots" aria-labelledby="gallery-heading" onFocusCapture={pauseForKeyboard}>
      <div className="shell section gallery">
        <div className="section-intro">
          <p className="eyebrow section-mark">{t.galleryLabel}</p>
          <h2 id="gallery-heading">{t.galleryHeading}</h2>
          <p>{t.galleryIntro}</p>
        </div>
        <div className="gallery-controls" role="group" aria-label={t.galleryViews}>
          {views.map(([view, Icon], viewIndex) => (
            <button type="button" aria-pressed={active === view} aria-controls="gallery-slides" key={view} onClick={() => select(viewIndex)}>
              <Icon size={17} aria-hidden="true" />{t.gallery[view].name}
            </button>
          ))}
        </div>
        <div className="gallery-preview">
          <figure className="gallery-frame">
            <m.div className="gallery-image" id="gallery-slides" ref={image} onHoverStart={() => setHovered(true)} onHoverEnd={() => setHovered(false)}>
              <AnimatePresence initial={false}>
                <GallerySlide key={language + active} src={screenshots[language][active]} alt={item.alt} reduced={reduced} />
              </AnimatePresence>
            </m.div>
            {!reduced && <div className="gallery-progress" aria-hidden="true"><m.div style={{ scaleX: progress }} /></div>}
            <figcaption className="gallery-caption" aria-live={autoplay ? 'off' : 'polite'} aria-atomic="true">
              <span><strong>{item.title}</strong> {item.body}</span>
              <span className="gallery-count" aria-hidden="true">{formatNumber(index + 1)} / {formatNumber(views.length)}</span>
            </figcaption>
          </figure>
          <div className="gallery-transport" role="group" aria-label={t.galleryPlayback}>
            <button className="gallery-play" type="button" onClick={() => setAutoplayOverride(!autoplay)} aria-controls="gallery-slides">
              {autoplay ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
              {autoplay ? t.galleryPause : t.galleryPlay}
            </button>
            <button type="button" aria-label={t.galleryPrevious} aria-controls="gallery-slides" onClick={() => select(index - 1)}><ChevronLeft size={19} aria-hidden="true" /></button>
            <button type="button" aria-label={t.galleryNext} aria-controls="gallery-slides" onClick={() => select(index + 1)}><ChevronRight size={19} aria-hidden="true" /></button>
          </div>
        </div>
      </div>
    </section>
  );
}
