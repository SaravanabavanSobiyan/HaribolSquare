import { useCallback, useEffect, useRef, useState } from 'react';

const API = import.meta.env.VITE_API_URL || '';
async function api(path, opts = {}) {
  const r = await fetch(API + path, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Something went wrong. Please try again.');
  return d;
}
const rs = (n) => 'Rs ' + Number(n || 0).toLocaleString('en-LK');
const FACEBOOK_URL = 'https://www.facebook.com/share/1AN98pLPZw/';
const TIKTOK_URL = 'https://www.tiktok.com/@haribolsquare?_r=1&_t=ZS-9BxwesJZQ5I';
const MAP_PLACE_URL = 'https://www.google.com/maps/search/Hari%20Bol%20Square/@9.73168701,80.02362877,17z?hl=en';
const MAP_DIRECTIONS_URL = 'https://www.google.com/maps/dir/?api=1&destination=9.73168701%2C80.02362877&travelmode=driving';
const HERO_PHOTOS = [
  { src: '/images/gallery/guest-bedroom-01.jpeg', alt: 'A guest bedroom at Haribol Square', kicker: 'A room to unwind', caption: 'Real spaces. A warm welcome.' },
  { src: '/images/gallery/guest-lounge-collage.jpeg', alt: 'Lounge and seating spaces at Haribol Square', kicker: 'Settle in and relax', caption: 'Comfort in every shared space.' },
  { src: '/images/gallery/banquet-evening.jpeg', alt: 'An evening celebration at Haribol Square', kicker: 'Make it a special moment', caption: 'Gather together in Jaffna.' },
];
const OPTS = [['singleNonAC', 'Single Non A/C'], ['familyNonAC', 'Family Non A/C'], ['singleAC', 'Single A/C'], ['familyAC', 'Family A/C']];
const toItem = (roomNo, key) => ({ roomNo, type: key.startsWith('family') ? 'family' : 'single', ac: !key.endsWith('NonAC') });
const addDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const nextDay = (d) => addDays(d, 1);
const fmt = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const STATUS = {
  pending: 'Waiting for staff approval',
  payment_submitted: 'Payment sent, staff are checking',
  cancel_requested: 'Cancellation asked for, staff are reviewing',
  confirmed: 'Confirmed',
  checked_in: 'Checked in',
  checked_out: 'Checked out',
  rejected: 'Not accepted, please call us',
  cancelled: 'Cancelled',
};
const MENU = [1, 2, 3, 4, 5, 6, 7].map((n) => `/images/menu-${n}.jpeg`);
const GALLERY = [
  { src: '/images/gallery/guest-bedroom-01.jpeg', category: 'Rooms', title: 'A guest bedroom', layout: 'tall' },
  { src: '/images/gallery/guest-bedroom-collage-01.jpeg', category: 'Rooms', title: 'Room and bed details' },
  { src: '/images/gallery/guest-bedroom-collage-02.jpeg', category: 'Rooms', title: 'Twin and single rooms' },
  { src: '/images/gallery/bedroom-bathroom-collage.jpeg', category: 'Rooms', title: 'Bedroom and bathroom' },
  { src: '/images/gallery/guest-bathroom-01.jpeg', category: 'Facilities', title: 'Bathroom facilities' },
  { src: '/images/gallery/guest-bathroom-02.jpeg', category: 'Facilities', title: 'Grey-tiled bathroom' },
  { src: '/images/gallery/guest-bathroom-03.jpeg', category: 'Facilities', title: 'Guest bathroom' },
  { src: '/images/gallery/bathroom-facilities-collage.jpeg', category: 'Facilities', title: 'Bathroom and shower facilities' },
  { src: '/images/gallery/guest-lounge-collage.jpeg', category: 'Shared spaces', title: 'Lounge and seating spaces' },
  { src: '/images/gallery/veranda-corridors-collage.jpeg', category: 'Shared spaces', title: 'Veranda and corridors' },
  { src: '/images/gallery/lounge-veranda-collage.jpeg', category: 'Shared spaces', title: 'Lounge and veranda' },
  { src: '/images/gallery/banquet-evening.jpeg', category: 'Events', title: 'An evening celebration' },
  { src: '/images/gallery/celebrations-dining-collage.jpeg', category: 'Events', title: 'Celebrations and dining' },
];
const GALLERY_FILTERS = ['All spaces', 'Rooms', 'Facilities', 'Shared spaces', 'Events'];

export default function App() {
  const [info, setInfo] = useState(null);
  const [infoError, setInfoError] = useState('');
  const [zoom, setZoom] = useState(null);
  const loadInfo = useCallback(() => {
    setInfoError('');
    api('/api/info').then(setInfo).catch((e) => setInfoError(e.message));
  }, []);
  useEffect(() => { loadInfo(); }, [loadInfo]);
  useEffect(() => {
    const sections = [...document.querySelectorAll('[data-reveal]')];
    if (!sections.length) return undefined;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) {
      sections.forEach((section) => section.classList.add('is-visible'));
      return undefined;
    }
    const observer = new IntersectionObserver((entries, currentObserver) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-visible');
        currentObserver.unobserve(entry.target);
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -44px 0px' });
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, []);
  const h = info?.hotel;
  const wa = (t) => `https://wa.me/${h?.whatsapp || '94766667484'}?text=${encodeURIComponent(t)}`;

  return (
    <>
      <header className="top">
        <a href="#top" className="brand" aria-label="Haribol Square home">
          <img src="/images/haribol-logo.png" alt="Haribol Square" />
        </a>
        <nav>
          <a href="#book">Book</a><a href="#mybooking">My booking</a><a href="#gallery">Gallery</a><a href="#rates">Rates</a><a href="#food">Food menu</a><a href="#about">About</a><a href="#contact">Contact</a>
        </nav>
        <a className="facebook-link social-link tiktok-link" href={TIKTOK_URL} target="_blank" rel="noopener noreferrer" aria-label="Visit Haribol Square on TikTok (opens in a new tab)">
          <span className="tiktok-mark" aria-hidden="true">♪</span><span className="facebook-word">TikTok</span>
        </a>
        <a className="facebook-link social-link" href={FACEBOOK_URL} target="_blank" rel="noopener noreferrer" aria-label="Visit Haribol Square on Facebook (opens in a new tab)">
          <span className="facebook-mark" aria-hidden="true">f</span><span className="facebook-word">Facebook</span>
        </a>
        <a className="btn small red header-book" href="#book">Book now <span aria-hidden="true">↗</span></a>
      </header>

      <main id="top">
        <section className="hero">
          <div className="hero-glow" aria-hidden="true" />
          <div className="wrap hero-grid">
            <div className="hero-copy">
              <p className="kicker"><span className="kicker-star" aria-hidden="true">✦</span> A warm welcome in Jaffna</p>
              <h1>Your Jaffna stay,<br /><em>made memorable.</em></h1>
              <p className="lead">Settle into a comfortable room or bungalow, and enjoy a thoughtful stay close to the places and people you came to see.</p>
              <div className="hero-cta">
                <a className="btn gold" href="#book">Find your stay <span aria-hidden="true">↗</span></a>
                <a className="btn ghost" href={wa('Hello Haribol Square, I would like to ask about a booking.')} target="_blank" rel="noreferrer">WhatsApp us</a>
              </div>
              <a className="hero-address" href={MAP_PLACE_URL} target="_blank" rel="noreferrer" aria-label="View Haribol Square's location on Google Maps">
                <span aria-hidden="true">⌖</span> Sir Pon Ramanathan Road · Maruthanamadam <span className="map-link-arrow" aria-hidden="true">↗</span>
              </a>
            </div>
            <div className="hero-art">
              <div className="hero-orbit hero-orbit-one" />
              <div className="hero-orbit hero-orbit-two" />
              <HeroPhotoCarousel />
              <div className="hero-note">
                <span className="hero-note-mark">✦</span>
                <span><b>A place to unwind</b><small>Rooms · Bungalows · Dining</small></span>
              </div>
            </div>
          </div>
        </section>

        {info ? <Booking info={info} /> : (
          <section id="book" className="sec book">
            <div className="wrap">
              <h2>Find your stay</h2>
              <p className={infoError ? 'err' : 'muted'} role={infoError ? 'alert' : undefined}>
                {infoError || 'Loading room rates and availability…'}
              </p>
              {infoError && <button className="btn red" onClick={loadInfo}>Try again</button>}
            </div>
          </section>
        )}

        <Gallery onZoom={setZoom} />

        <section id="rates" className="sec" data-reveal>
          <div className="wrap">
            <h2>Room rates and details</h2>
            <p className="muted">Our rate card, exactly as printed. Tap the image to zoom.</p>
            <img className="card-img" src="/images/rate-card.jpeg" alt="Haribol Square room rates, bungalows, notes and services" onClick={() => setZoom('/images/rate-card.jpeg')} />
            {info && (
              <details className="notes">
                <summary>Read the notes as text</summary>
                <ul>{info.notes.map((n) => <li key={n.no}><b>Note {n.no}:</b> {n.text}</li>)}</ul>
              </details>
            )}
          </div>
        </section>

        <MenuCarousel onZoom={setZoom} />

        <section id="about" className="sec" data-reveal>
          <div className="wrap">
            <h2>Vision and mission</h2>
            <img className="card-img narrow" src="/images/vision-mission.jpeg" alt="Haribol Square vision and mission" onClick={() => setZoom('/images/vision-mission.jpeg')} />
          </div>
        </section>

        <section id="contact" className="sec dark" data-reveal>
          <div className="wrap contact">
            <div>
              <h2>Contact</h2>
              <a className="map-address" href={MAP_PLACE_URL} target="_blank" rel="noreferrer">
                <span className="map-address-pin" aria-hidden="true">⌖</span>
                <span>{h?.address || 'No.342. Sir Pon Ramanathan Road, Maruthanamadam, Jaffna.'}</span>
              </a>
              <p className="map-hint">Tap the address to view our location, or get a route from where you are.</p>
              <div className="hero-cta map-actions">
                <a className="btn gold" href={MAP_PLACE_URL} target="_blank" rel="noreferrer">View location <span aria-hidden="true">↗</span></a>
                <a className="btn ghost" href={MAP_DIRECTIONS_URL} target="_blank" rel="noreferrer">Get directions <span aria-hidden="true">↗</span></a>
              </div>
              <p className="phones">{(h?.phones || ['0766667484', '021 3212863', '021 224 3848']).filter((p) => p !== '0212243848').map((p) => <a key={p} href={`tel:${p.replace(/\s/g, '')}`}>{p}</a>)}</p>
              <div className="hero-cta contact-actions">
                <a className="btn gold" href={wa('Hello Haribol Square, I would like to ask about a booking.')} target="_blank" rel="noreferrer">WhatsApp</a>
                <a className="btn ghost" href="tel:0766667484">Call 0766667484</a>
                <a className="btn ghost facebook-action" href={FACEBOOK_URL} target="_blank" rel="noopener noreferrer">Follow us on Facebook <span aria-hidden="true">↗</span></a>
                <a className="btn ghost facebook-action" href={TIKTOK_URL} target="_blank" rel="noopener noreferrer">Follow us on TikTok <span aria-hidden="true">↗</span></a>
              </div>
            </div>
            <ul className="services">{(h?.services || []).map((s) => <li key={s}>{s}</li>)}</ul>
          </div>
        </section>
      </main>
      <footer className="site-footer">
        <span>© Haribol Square, Jaffna</span>
        <a href={FACEBOOK_URL} target="_blank" rel="noopener noreferrer">Follow us on Facebook <span aria-hidden="true">↗</span></a>
        <a href={TIKTOK_URL} target="_blank" rel="noopener noreferrer">Follow us on TikTok <span aria-hidden="true">↗</span></a>
      </footer>

      {zoom && <div className="lightbox" onClick={() => setZoom(null)}><img src={zoom} alt="Enlarged" /><button aria-label="Close">×</button></div>}
      <Chat />
    </>
  );
}

function HeroPhotoCarousel() {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [hovered, setHovered] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || false);
  const photo = HERO_PHOTOS[index];

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!media) return undefined;
    const update = () => setReducedMotion(media.matches);
    update();
    media.addEventListener?.('change', update);
    return () => media.removeEventListener?.('change', update);
  }, []);

  useEffect(() => {
    if (!playing || hovered || reducedMotion) return undefined;
    const timer = window.setInterval(() => {
      if (!document.hidden) setIndex((current) => (current + 1) % HERO_PHOTOS.length);
    }, 5600);
    return () => window.clearInterval(timer);
  }, [playing, hovered, reducedMotion]);

  const showPhoto = (nextIndex) => {
    setPlaying(false);
    setIndex((nextIndex + HERO_PHOTOS.length) % HERO_PHOTOS.length);
  };

  return (
    <figure
      className="hero-photo"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocusCapture={(event) => {
        if (event.target.matches(':focus-visible')) setPlaying(false);
      }}
    >
      <img key={photo.src} src={photo.src} alt={photo.alt} loading="eager" />
      <figcaption><span>{photo.kicker}</span><b>{photo.caption}</b></figcaption>
      <div className="hero-photo-controls" role="group" aria-label="Property photos">
        {HERO_PHOTOS.map((item, photoIndex) => (
          <button
            type="button"
            key={item.src}
            className={`hero-photo-dot${photoIndex === index ? ' on' : ''}`}
            onClick={() => showPhoto(photoIndex)}
            aria-label={`Show photo ${photoIndex + 1}: ${item.alt}`}
            aria-pressed={photoIndex === index}
          />
        ))}
        <button
          type="button"
          className="hero-photo-toggle"
          onClick={() => setPlaying((current) => !current)}
          disabled={reducedMotion}
          aria-label={reducedMotion ? 'Automatic photo changes disabled by reduced motion preference' : `${playing ? 'Pause' : 'Play'} automatic property photos`}
          aria-pressed={playing && !reducedMotion}
        >
          <span aria-hidden="true">{reducedMotion ? 'Ⅱ' : playing ? 'Ⅱ' : '▶'}</span>
        </button>
      </div>
    </figure>
  );
}

function Gallery({ onZoom }) {
  const [filter, setFilter] = useState('All spaces');
  const photos = filter === 'All spaces' ? GALLERY : GALLERY.filter((photo) => photo.category === filter);

  return (
    <section id="gallery" className="sec gallery" data-reveal>
      <div className="wrap">
        <div className="gallery-heading">
          <div>
            <p className="gallery-kicker">A look around Haribol Square</p>
            <h2>Real spaces. Real photos.</h2>
            <p className="muted">See our guest rooms, facilities, shared spaces and celebrations in photos from the property.</p>
          </div>
          <a className="btn dark gallery-cta" href="#book">Check your dates <span aria-hidden="true">↗</span></a>
        </div>
        <div className="gallery-filters" role="group" aria-label="Filter property photos">
          {GALLERY_FILTERS.map((category) => (
            <button type="button" key={category} className={filter === category ? 'on' : ''} aria-pressed={filter === category} onClick={() => setFilter(category)}>
              {category}
            </button>
          ))}
        </div>
        <div className="gallery-grid">
          {photos.map((photo) => (
            <button type="button" key={photo.src} className={`gallery-card${photo.layout ? ` ${photo.layout}` : ''}`} onClick={() => onZoom(photo.src)} aria-label={`View photo: ${photo.title}`}>
              <img src={photo.src} alt={photo.title} loading="lazy" />
              <span className="gallery-caption">
                <small>{photo.category}</small>
                <b>{photo.title}</b>
                <span>View photo <span aria-hidden="true">↗</span></span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

function MenuCarousel({ onZoom }) {
  const [page, setPage] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [hovered, setHovered] = useState(false);
  const [inView, setInView] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const carouselRef = useRef(null);
  const touchStartX = useRef(null);
  const pageNumber = String(page + 1).padStart(2, '0');
  const pageCount = String(MENU.length).padStart(2, '0');

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!media) return undefined;
    const update = () => setReducedMotion(media.matches);
    update();
    media.addEventListener?.('change', update);
    return () => media.removeEventListener?.('change', update);
  }, []);

  useEffect(() => {
    const element = carouselRef.current;
    if (!element || !('IntersectionObserver' in window)) {
      setInView(true);
      return undefined;
    }
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.2 });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!playing || hovered || !inView || reducedMotion) return undefined;
    const timer = window.setInterval(() => {
      if (!document.hidden) setPage((current) => (current + 1) % MENU.length);
    }, 6200);
    return () => window.clearInterval(timer);
  }, [playing, hovered, inView, reducedMotion]);

  const showPage = (index) => {
    setPlaying(false);
    setPage((index + MENU.length) % MENU.length);
  };
  const swipeStart = (event) => { touchStartX.current = event.touches[0]?.clientX ?? null; };
  const swipeEnd = (event) => {
    if (touchStartX.current === null) return;
    const distance = (event.changedTouches[0]?.clientX ?? touchStartX.current) - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(distance) > 48) showPage(page + (distance < 0 ? 1 : -1));
  };

  return (
    <section id="food" className="sec dark food-menu" data-reveal>
      <div className="wrap">
        <div className="menu-heading">
          <div>
            <p className="menu-kicker">From our kitchen</p>
            <h2>Take a taste of Jaffna</h2>
          </div>
          <span className="menu-total">{MENU.length} menu pages</span>
        </div>
        <div
          className="menu-carousel"
          ref={carouselRef}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          onFocusCapture={(event) => {
            if (event.target.matches(':focus-visible')) setPlaying(false);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
              event.preventDefault();
              showPage(page + (event.key === 'ArrowRight' ? 1 : -1));
            }
          }}
        >
          <div className="menu-story">
            <span className="menu-story-mark" aria-hidden="true">✦</span>
            <p className="menu-story-label">A little something delicious</p>
            <h3>Good food belongs in every good stay.</h3>
          </div>
          <div className="menu-viewer">
            <div
              className="menu-stage"
              onTouchStart={swipeStart}
              onTouchEnd={swipeEnd}
              onTouchCancel={() => { touchStartX.current = null; }}
            >
              <button type="button" className="menu-arrow menu-prev" onClick={() => showPage(page - 1)} aria-label="Previous menu page">←</button>
              <figure className="menu-page" key={MENU[page]}>
                <button type="button" className="menu-page-open" onClick={() => onZoom(MENU[page])} aria-label={`Enlarge menu page ${page + 1}`}>
                  <img src={MENU[page]} alt={`Haribol Square restaurant menu, page ${page + 1}`} loading="lazy" draggable="false" />
                </button>
              </figure>
              <button type="button" className="menu-arrow menu-next" onClick={() => showPage(page + 1)} aria-label="Next menu page">→</button>
            </div>
            <div className="menu-controls">
              <div className="menu-counter" aria-live={playing && !hovered && !reducedMotion ? 'off' : 'polite'}><b>{pageNumber}</b><span>/</span>{pageCount}</div>
              <div className="menu-dots" role="group" aria-label="Choose a menu page">
                {MENU.map((src, index) => (
                  <button
                    type="button"
                    key={src}
                    className={page === index ? 'on' : ''}
                    onClick={() => showPage(index)}
                    aria-label={`Show menu page ${index + 1}`}
                    aria-current={page === index ? 'page' : undefined}
                  />
                ))}
              </div>
              <button
                type="button"
                className="menu-play"
                onClick={() => setPlaying((current) => !current)}
                disabled={reducedMotion}
                aria-label={reducedMotion ? 'Automatic slideshow disabled by reduced motion preference' : `${playing ? 'Pause' : 'Play'} automatic menu slideshow`}
                aria-pressed={playing && !reducedMotion}
              >
                <span aria-hidden="true">{reducedMotion ? 'Ⅱ' : playing ? 'Ⅱ' : '▶'}</span>
                {reducedMotion ? 'Motion off' : playing ? 'Pause' : 'Auto-play'}
              </button>
            </div>
            <div className="menu-progress" aria-hidden="true">
              <span
                key={`${page}-${playing}-${hovered}-${inView}-${reducedMotion}`}
                className={playing && !hovered && inView && !reducedMotion ? 'running' : ''}
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function Booking({ info }) {
  const [ci, setCi] = useState('');
  const [co, setCo] = useState('');
  const [data, setData] = useState(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [step, setStep] = useState('dates');
  const [mode, setMode] = useState('rooms');
  const [sel, setSel] = useState({});
  const [bsel, setBsel] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const [mineVersion, setMineVersion] = useState(0);
  const detailsRef = useRef(null);
  const stepPanelRef = useRef(null);
  const [form, setForm] = useState({ name: '', phone: '', email: '', address: '', checkInTime: '22:00', checkOutTime: '22:00', people: 2, hotWater: false, notes: '' });
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  useEffect(() => {
    if (info.today && !ci) {
      const start = nextDay(info.today);
      setCi(start);
      setCo(nextDay(start));
    }
  }, [info.today, ci]);

  const resetSearch = () => {
    setHasSearched(false);
    setData(null);
    setSel({});
    setBsel(null);
    setMode('rooms');
    setErr('');
    setStep('dates');
  };
  const changeCheckIn = (value) => {
    setCi(value);
    if (co && co <= value) setCo('');
    resetSearch();
  };
  const changeCheckOut = (value) => {
    setCo(value);
    resetSearch();
  };
  const searchAvailability = () => {
    if (!ci || !co || co <= ci) {
      setErr('Choose a valid check-in and check-out date to continue.');
      return;
    }
    setErr('');
    setData(null);
    setSel({});
    setBsel(null);
    setMode('rooms');
    setHasSearched(true);
    setStep('rooms');
  };

  const load = useCallback(async () => {
    if (!ci || !co || co <= ci) { setData(null); return; }
    try {
      const d = await api(`/api/availability?checkIn=${ci}&checkOut=${co}`);
      setData(d); setErr('');
      setSel((s) => Object.fromEntries(Object.entries(s).filter(([n]) => d.rooms.find((r) => r.roomNo === n)?.available)));
      setBsel((b) => (b && d.bungalows.find((x) => x.code === b.code)?.available ? b : null));
    } catch (e) { setErr(e.message); setData(null); }
  }, [ci, co]);
  useEffect(() => {
    if (!hasSearched) return undefined;
    load();
    const timer = setInterval(load, 15000);
    return () => clearInterval(timer);
  }, [load, hasSearched]);

  const nights = data?.nights ?? (ci && co && co > ci ? Math.round((Date.parse(co) - Date.parse(ci)) / 864e5) : 0);
  const roomCount = mode === 'bungalow' ? (bsel ? info.bungalows.find((b) => b.code === bsel.code).rooms.length : 0) : Object.keys(sel).length;
  const perNight = mode === 'bungalow'
    ? (bsel ? (() => { const b = info.bungalows.find((x) => x.code === bsel.code); return bsel.ac ? b.ac : b.nonAc; })() : 0)
    : Object.entries(sel).reduce((s, [n, k]) => s + (data?.rooms.find((r) => r.roomNo === n)?.prices[k] || 0), 0);
  const total = perNight * nights + (form.hotWater ? 500 * nights * roomCount : 0);
  const currentStep = ['dates', 'rooms', 'details'].indexOf(step);

  useEffect(() => {
    if (step === 'details' && data && !roomCount) {
      setErr('Availability changed. Please choose your room again.');
      setStep('rooms');
    }
  }, [step, data, roomCount]);

  useEffect(() => {
    if (step === 'details') (detailsRef.current || stepPanelRef.current)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    else if (step === 'rooms') stepPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [step]);

  async function submit(e) {
    e.preventDefault(); setErr('');
    if (!roomCount) return setErr('Please select a room or a bungalow first.');
    setBusy(true);
    try {
      const body = { ...form, checkIn: ci, checkOut: co, people: Number(form.people) };
      if (mode === 'bungalow') body.bungalow = bsel; else body.items = Object.entries(sel).map(([n, k]) => toItem(n, k));
      const b = await api('/api/bookings', { method: 'POST', body });
      rememberMine({ ref: b.ref, phone: form.phone });
      setMineVersion((v) => v + 1);
      setDone({ ...b, _phone: form.phone });
      window.scrollTo({ top: document.getElementById('book').offsetTop - 60, behavior: 'smooth' });
    } catch (e2) { setErr(e2.message); load(); } finally { setBusy(false); }
  }

  return (
    <section id="book" className="sec book">
      <div className="wrap">
        <h2>Find your stay</h2>
        <p className="muted">Choose your dates to begin. We’ll check live availability, then guide you through choosing a room and sending your request. No login needed.</p>
        {done ? <Summary b={done} info={info} onChange={setDone} onNew={() => { setDone(null); resetSearch(); }} /> : (
          <>
            <ol className="booking-steps" aria-label="Booking steps">
              {['Dates', 'Choose stay', 'Your details'].map((label, index) => (
                <li key={label} className={currentStep === index ? 'active' : currentStep > index ? 'complete' : ''} aria-current={currentStep === index ? 'step' : undefined}>
                  <span>{index + 1}</span>{label}
                </li>
              ))}
            </ol>
            <div className="booking-step-panel" ref={stepPanelRef}>
              {step === 'dates' && (
                <>
                  <p className="booking-step-intro">Step 1 · Choose your check-in and check-out dates to see what’s available.</p>
                  <div className="dates">
                    <label>Check-in date<input type="date" min={info.today} max={addDays(info.lastDate, -1)} value={ci} onChange={(e) => changeCheckIn(e.target.value)} /></label>
                    <label>Check-out date<input type="date" min={ci ? nextDay(ci) : info.today} max={info.lastDate} value={co} onChange={(e) => changeCheckOut(e.target.value)} disabled={!ci} /></label>
                    <div className="nights">{nights ? `${nights} night${nights > 1 ? 's' : ''}` : 'Choose dates'}</div>
                    <div className="stay-lengths" aria-label="Choose stay length">
                      <span>Quick stay</span>
                      {[1, 2, 3, 7].map((n) => (
                        <button type="button" key={n} className={nights === n ? 'on' : ''} disabled={!ci || addDays(ci, n) > info.lastDate} onClick={() => { setCo(addDays(ci, n)); resetSearch(); }}>
                          {n} night{n > 1 ? 's' : ''}
                        </button>
                      ))}
                    </div>
                  </div>
                  {err && <p className="err" role="alert">{err}</p>}
                  <div className="booking-action-row">
                    <span>No payment or login needed to check availability.</span>
                    <button type="button" className="btn red" onClick={searchAvailability} disabled={!ci || !co || co <= ci}>Check availability <span aria-hidden="true">↗</span></button>
                  </div>
                </>
              )}

              {step === 'rooms' && (
                <>
                  {err && (
                    <div className="booking-error" role="alert">
                      <p className="err">{err}</p>
                      {hasSearched && <button type="button" className="btn ghost-dark small" onClick={() => { setErr(''); load(); }}>Try availability again</button>}
                    </div>
                  )}
                  {hasSearched && !data && !err && <p className="live" role="status">Checking availability for your dates…</p>}
                  {data && (
                    <>
                      <div className={'availability-banner' + (data.advanceRequired ? ' advance-required' : '')} role="status">
                        <span className="availability-dot" />
                        <b>{data.rooms.filter((r) => r.available).length} rooms and {data.bungalows.filter((b) => b.available).length} bungalows available</b>
                        <span>for {fmt(ci)} – {fmt(co)} · {data.advanceRequired ? 'advance required before confirmation' : 'no advance upfront'} · live</span>
                      </div>
                      <div className="booking-step-toolbar">
                        <p>Step 2 · Choose one or more room rates, or book a whole bungalow.</p>
                        <button type="button" className="btn ghost-dark small" onClick={resetSearch}>Change dates</button>
                      </div>
                      <div className="tabs" role="tablist" aria-label="Choose what to book">
                        <button type="button" role="tab" aria-selected={mode === 'rooms'} className={mode === 'rooms' ? 'on' : ''} onClick={() => setMode('rooms')}>Individual rooms</button>
                        <button type="button" role="tab" aria-selected={mode === 'bungalow'} className={mode === 'bungalow' ? 'on' : ''} onClick={() => setMode('bungalow')}>Whole bungalow</button>
                      </div>
                      {roomCount > 0 && (
                        <div className="selection-summary">
                          <div>
                            <small>YOUR STAY</small>
                            <b>{mode === 'bungalow' ? `Bungalow ${bsel.code}` : `${roomCount} room${roomCount === 1 ? '' : 's'} selected`}</b>
                            <span>{fmt(ci)} – {fmt(co)} · {nights} night{nights === 1 ? '' : 's'}</span>
                          </div>
                          <strong>{rs(total)}</strong>
                          <button type="button" className="btn red small" onClick={() => setStep('details')}>Continue to details ↓</button>
                        </div>
                      )}
                      {mode === 'rooms' ? (
                        <div className="rooms">
                          {data.rooms.map((r) => (
                            <article key={r.roomNo} className={'room' + (r.available ? '' : ' off') + (sel[r.roomNo] ? ' picked' : '')}>
                              <header><h3>Room {r.roomNo}</h3><span className={'tag ' + (r.available ? 'ok' : 'no')}>{r.available ? 'Available' : r.blockedBy === 'walkin' ? 'Occupied' : 'Booked'}</span></header>
                              <p className="beds">{r.bungalow && <b>{r.bungalow}. </b>}{r.beds}</p>
                              {r.available && (
                                <div className="opts">
                                  {OPTS.filter(([k]) => r.prices[k]).map(([k, label]) => (
                                    <button type="button" key={k} className={sel[r.roomNo] === k ? 'on' : ''} onClick={() => setSel((s) => { const n = { ...s }; if (n[r.roomNo] === k) delete n[r.roomNo]; else n[r.roomNo] = k; return n; })}>
                                      {label}<b>{rs(r.prices[k])} <small>/ night</small></b>
                                    </button>
                                  ))}
                                </div>
                              )}
                            </article>
                          ))}
                        </div>
                      ) : (
                        <div className="rooms">
                          {data.bungalows.map((b) => (
                            <article key={b.code} className={'room' + (b.available ? '' : ' off') + (bsel?.code === b.code ? ' picked' : '')}>
                              <header><h3>Bungalow {b.code}</h3><span className={'tag ' + (b.available ? 'ok' : 'no')}>{b.available ? 'Available' : 'Not free'}</span></header>
                              <p className="beds">Rooms {b.rooms.join(', ')}</p>
                              {b.available && (
                                <div className="opts">
                                  <button type="button" className={bsel?.code === b.code && !bsel.ac ? 'on' : ''} onClick={() => setBsel({ code: b.code, ac: false })}>Non A/C<b>{rs(b.nonAc)} <small>/ night</small></b></button>
                                  <button type="button" className={bsel?.code === b.code && bsel.ac ? 'on' : ''} onClick={() => setBsel({ code: b.code, ac: true })}>A/C {b.acNote}<b>{rs(b.ac)} <small>/ night</small></b></button>
                                </div>
                              )}
                            </article>
                          ))}
                        </div>
                      )}
                      {roomCount === 0 && (
                        <div className="selection-prompt">
                          <span className="prompt-icon" aria-hidden="true">↓</span>
                          <div><b>Choose your stay to continue</b><span>Select an available room rate or bungalow option. Your estimated total will appear here.</span></div>
                        </div>
                      )}
                    </>
                  )}
                </>
              )}

              {step === 'details' && data && roomCount > 0 && (
                <>
                  <div className="booking-review">
                    <div><small>YOUR STAY</small><b>{mode === 'bungalow' ? `Bungalow ${bsel.code}` : `${roomCount} room${roomCount === 1 ? '' : 's'} selected`}</b><span>{fmt(ci)} – {fmt(co)} · {nights} night{nights === 1 ? '' : 's'}</span></div>
                    <strong>{rs(total)}</strong>
                  </div>
                  {err && <p className="err" role="alert">{err}</p>}
                  <form ref={detailsRef} id="booking-details" className="details" onSubmit={submit}>
                    <div className="details-heading"><div><h3>Step 3 · Your details</h3><p>Tell us who’s staying. Your booking is sent to our team for review.</p></div><button type="button" className="btn ghost-dark small" onClick={() => setStep('rooms')}>Back</button></div>
                    <div className="grid">
                      <label>Full name<input required value={form.name} onChange={set('name')} autoComplete="name" /></label>
                      <label>Contact number<input required type="tel" value={form.phone} onChange={set('phone')} autoComplete="tel" /></label>
                      <label className="full">Address<input required value={form.address} onChange={set('address')} autoComplete="street-address" /></label>
                      <label>Email (optional)<input type="email" value={form.email} onChange={set('email')} /></label>
                      <label>How many people will stay<input required type="number" min="1" max="200" value={form.people} onChange={set('people')} /></label>
                      <label>Check-in time<input required type="time" value={form.checkInTime} onChange={set('checkInTime')} /></label>
                      <label>Check-out time<input required type="time" value={form.checkOutTime} onChange={set('checkOutTime')} /></label>
                      <label className="check full"><input type="checkbox" checked={form.hotWater} onChange={set('hotWater')} /> I need hot water (Rs 500 per day, Note 3)</label>
                      <label className="full">Anything else we should know (optional)<textarea rows="2" value={form.notes} onChange={set('notes')} /></label>
                    </div>
                    <p className="note-id">Valid ID must be shown at check-in for all guests. Check-In Out Time: 22:00 Hours.</p>
                    <div className="bar">
                      <div>
                        <b>{mode === 'bungalow' ? `Bungalow ${bsel.code}` : `${roomCount} room${roomCount === 1 ? '' : 's'} selected`}</b>
                        <span>Estimated total {rs(total)} for {nights} night{nights === 1 ? '' : 's'}. {data.advanceRequired ? `Advance ${rs(Math.ceil((total * info.advancePercent) / 100 / 100) * 100)} required before staff can confirm.` : 'No advance required; staff will review availability and approve your request.'}</span>
                      </div>
                      <button className="btn red" disabled={busy}>{busy ? 'Sending…' : 'Send booking request'}</button>
                    </div>
                  </form>
                </>
              )}
              {step === 'details' && (!data || !roomCount) && err && (
                <div className="booking-error" role="alert"><p className="err">{err}</p><button type="button" className="btn ghost-dark small" onClick={() => setStep(data ? 'rooms' : 'dates')}>Back to availability</button></div>
              )}
            </div>
          </>
        )}
        <MyBookings version={mineVersion} onOpen={(b) => setDone(b)} />
      </div>
    </section>
  );
}

function Summary({ b, info, onChange, onNew }) {
  const [pay, setPay] = useState({ reference: '', amount: b.advance });
  const [msg, setMsg] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [cancelMsg, setCancelMsg] = useState('');
  const bank = info.hotel.bank;
  const onChangeRef = useRef(onChange);
  useEffect(() => { onChangeRef.current = onChange; }, [onChange]);
  // Keep an open booking current, so an approval by staff shows here without a reload.
  useEffect(() => {
    if (!b.ref || !b._phone) return undefined;
    const timer = setInterval(() => {
      api(`/api/bookings/lookup?ref=${encodeURIComponent(b.ref)}&phone=${encodeURIComponent(b._phone)}`)
        .then((nb) => onChangeRef.current({ ...nb, _phone: b._phone }))
        .catch(() => {});
    }, 15000);
    return () => clearInterval(timer);
  }, [b.ref, b._phone]);
  async function cancelStay() {
    const paid = Number(b.paidAmount || 0);
    const warn = paid > 0
      ? `Ask to cancel ${b.ref}? The advance of ${rs(paid)} you already paid is not refundable.`
      : `Ask to cancel ${b.ref}? Our staff will confirm the cancellation.`;
    if (!window.confirm(warn)) return;
    setCancelling(true); setCancelMsg('');
    try {
      const nb = await api(`/api/bookings/${b.ref}/cancel-request`, { method: 'POST', body: { phone: b._phone } });
      onChange({ ...nb, _phone: b._phone });
    } catch (er) { setCancelMsg(er.message); } finally { setCancelling(false); }
  }
  async function sendPay(e) {
    e.preventDefault(); setMsg('');
    try { const nb = await api(`/api/bookings/${b.ref}/payment`, { method: 'POST', body: { phone: b._phone, ...pay } }); onChange({ ...nb, _phone: b._phone }); }
    catch (er) { setMsg(er.message); }
  }
  return (
    <div className="summary">
      <p className="ref">Booking reference <b>{b.ref}</b></p>
      <p className={'status s-' + b.status}>{b.status === 'pending' && b.advanceRequired ? 'Waiting for advance payment' : STATUS[b.status]}</p>
      <dl>
        <dt>Guest</dt><dd>{b.name}, {b.phone}</dd>
        <dt>Stay</dt><dd>{fmt(b.checkIn)} {b.checkInTime} to {fmt(b.checkOut)} {b.checkOutTime} ({b.nights} night{b.nights > 1 ? 's' : ''})</dd>
        <dt>Rooms</dt><dd>{b.bungalow ? `Bungalow ${b.bungalow.code} (${b.bungalow.ac ? 'A/C' : 'Non A/C'}), rooms ` : ''}{b.roomNos.join(', ')}{b.hotWater ? ', hot water' : ''}</dd>
        <dt>Total</dt><dd>{rs(b.total)}</dd>
        {b.paidAmount > 0 && <><dt>Paid</dt><dd>{rs(b.paidAmount)}</dd></>}
      </dl>
      {['pending', 'payment_submitted'].includes(b.status) && b.advanceRequired && (
        <div className="pay">
          <h3>Pay the advance</h3>
          <p>Suggested advance: <b>{rs(b.advance)}</b>. Transfer to:</p>
          <p className="bank"><b>{bank.bank}</b> account <b>{bank.accountNo}</b>, {bank.name}</p>
          <p>Then enter your payment reference below. Staff check the payment and confirm your booking here and by phone.</p>
          <form onSubmit={sendPay} className="payform">
            <label>Payment reference / slip number<input required value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} /></label>
            <label>Amount paid (Rs)<input required type="number" min={b.advance} value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></label>
            <button className="btn red">{b.status === 'payment_submitted' ? 'Update payment details' : 'I have paid'}</button>
          </form>
          {b.payment?.reference && <p className="muted">Sent: {b.payment.reference}, {rs(b.payment.amount)}</p>}
          {msg && <p className="err">{msg}</p>}
        </div>
      )}
      {['pending', 'payment_submitted'].includes(b.status) && !b.advanceRequired && (
        <p className="no-advance-note">No advance is required for these dates. Your booking request is waiting for staff to review availability and approve it.</p>
      )}
      {CANCELABLE.includes(b.status) && (
        <div className="cancel-stay">
          <h3>Need to cancel this booking?</h3>
          <p>You can ask us to cancel at any time. {b.paidAmount > 0 ? `The advance of ${rs(b.paidAmount)} you already paid is not refundable.` : 'No advance has been paid.'} Our staff confirm every cancellation, and the status here updates when they do.</p>
          <button className="btn ghost-dark" onClick={cancelStay} disabled={cancelling}>{cancelling ? 'Sending…' : 'Request cancellation'}</button>
          {cancelMsg && <p className="err" role="alert">{cancelMsg}</p>}
        </div>
      )}
      <p className="muted">Save your reference. Your booking stays in “My bookings” below with its live status, or call {info.hotel.phones[0]}.</p>
      <button className="btn ghost-dark" onClick={onNew}>Make another booking</button>
    </div>
  );
}

// A guest never needs an account: the bookings they made are remembered on this
// device (reference + phone only) so they can always come back and see the live
// status after staff approve, and ask for a cancellation.
const MINE_KEY = 'hb_my_bookings';
const CANCELABLE = ['pending', 'payment_submitted', 'confirmed'];

function readMine() {
  try {
    const raw = JSON.parse(localStorage.getItem(MINE_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((x) => x && x.ref && x.phone) : [];
  } catch { return []; }
}
function writeMine(list) {
  try { localStorage.setItem(MINE_KEY, JSON.stringify(list.slice(-12))); } catch { /* storage is optional */ }
  return list;
}
function rememberMine(entry) {
  return writeMine([...readMine().filter((x) => x.ref !== entry.ref), entry]);
}

function MyBookings({ version, onOpen }) {
  const [mine, setMine] = useState(readMine);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [busyRef, setBusyRef] = useState('');
  const [reasons, setReasons] = useState({});
  const [add, setAdd] = useState({ ref: '', phone: '' });
  const [addErr, setAddErr] = useState('');
  const [finding, setFinding] = useState(false);

  useEffect(() => { setMine(readMine()); }, [version]);

  const load = useCallback(async (list) => {
    if (!list.length) { setRows([]); return; }
    setLoading(true);
    try {
      const found = await Promise.all(list.map((x) =>
        api(`/api/bookings/lookup?ref=${encodeURIComponent(x.ref)}&phone=${encodeURIComponent(x.phone)}`)
          .then((b) => ({ ...b, _phone: x.phone }))
          .catch(() => null)));
      setRows(found.filter(Boolean));
      setErr('');
    } catch (e) { setErr(e.message); } finally { setLoading(false); }
  }, []);

  useEffect(() => { load(mine); }, [mine, load]);
  // Keep the status current, so an approval by staff shows up without a reload.
  useEffect(() => {
    if (!mine.length) return undefined;
    const timer = setInterval(() => load(mine), 15000);
    const refresh = () => load(mine);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [mine, load]);

  async function askCancel(row) {
    const paid = Number(row.paidAmount || 0);
    const warn = paid > 0
      ? `Ask to cancel ${row.ref}? The advance of ${rs(paid)} you already paid is not refundable.`
      : `Ask to cancel ${row.ref}? Our staff will confirm the cancellation.`;
    if (!window.confirm(warn)) return;
    setBusyRef(row.ref); setErr('');
    try {
      const nb = await api(`/api/bookings/${row.ref}/cancel-request`, { method: 'POST', body: { phone: row._phone, reason: reasons[row.ref] || '' } });
      setRows((prev) => prev.map((x) => (x.ref === nb.ref ? { ...nb, _phone: row._phone } : x)));
      setReasons((r) => ({ ...r, [row.ref]: '' }));
    } catch (e) { setErr(e.message); } finally { setBusyRef(''); }
  }

  async function find(e) {
    e.preventDefault(); setAddErr(''); setFinding(true);
    try {
      const d = await api(`/api/bookings/find?phone=${encodeURIComponent(add.phone)}&ref=${encodeURIComponent(add.ref)}`);
      const list = d.bookings || [];
      if (!list.length) {
        setAddErr(`No booking found for ${add.phone}. Check the number you booked with, or call 076 666 7484.`);
        return;
      }
      let saved = readMine();
      list.forEach((b) => { saved = [...saved.filter((x) => x.ref !== b.ref), { ref: b.ref, phone: add.phone }]; });
      writeMine(saved);
      setMine(readMine());
      setRows(list.map((b) => ({ ...b, _phone: add.phone })));
      setAdd({ ref: '', phone: add.phone });
    } catch (e2) { setAddErr(e2.message); } finally { setFinding(false); }
  }

  function forget(ref) {
    setMine(writeMine(readMine().filter((x) => x.ref !== ref)));
    setRows((prev) => prev.filter((x) => x.ref !== ref));
  }

  return (
    <section id="mybooking" className="mybookings">
      <h3>My bookings</h3>
      <p className="muted">Bookings made on this device stay here with their live status — no login needed. When our staff approve or cancel a booking, it updates here.</p>
      {err && <p className="err" role="alert">{err}</p>}
      {loading && !rows.length && <p className="muted">Checking your bookings…</p>}
      {!loading && !rows.length && <p className="muted">No booking is saved on this device yet. Use the box below to find it with your phone number.</p>}
      {rows.map((b) => (
        <article key={b.ref} className={'mybooking s-' + b.status}>
          <header>
            <b>{b.ref}</b>
            <span className={'status s-' + b.status}>{b.status === 'pending' && b.advanceRequired ? 'Waiting for advance payment' : STATUS[b.status]}</span>
          </header>
          <p className="who"><b>{b.name}</b> · {b.phone}</p>
          <p>{fmt(b.checkIn)} {b.checkInTime} – {fmt(b.checkOut)} {b.checkOutTime}, {b.nights} night{b.nights > 1 ? 's' : ''}</p>
          <p>{b.bungalow ? `Bungalow ${b.bungalow.code}, rooms ` : 'Rooms '}{b.roomNos.join(', ')}{b.hotWater ? ' · hot water' : ''}</p>
          <p>Total {rs(b.total)}{b.paidAmount > 0 ? ` · paid ${rs(b.paidAmount)} · balance ${rs(Math.max(0, b.total - b.paidAmount))}` : ''}</p>
          {b.payment?.reference && <p className="muted">Payment reference {b.payment.reference}</p>}
          {b.status === 'cancel_requested' && (
            <p className="muted">Your cancellation is with our staff. {b.paidAmount > 0 ? `The advance of ${rs(b.paidAmount)} is not refundable.` : 'No advance was paid.'}</p>
          )}
          {b.status === 'cancelled' && (
            <p className="muted">This booking is cancelled. {b.advanceForfeited > 0 ? `The advance of ${rs(b.advanceForfeited)} is not refundable.` : ''}</p>
          )}
          {b.status === 'confirmed' && <p className="muted">Confirmed by our staff. Please bring a valid ID for every guest at check-in.</p>}
          <div className="acts">
            {CANCELABLE.includes(b.status) && (
              <>
                <input className="cancel-reason" placeholder="Reason for cancelling (optional)" value={reasons[b.ref] || ''} onChange={(e) => setReasons((r) => ({ ...r, [b.ref]: e.target.value }))} aria-label={'Cancellation reason for ' + b.ref} />
                <button type="button" className="btn ghost-dark small" disabled={busyRef === b.ref} onClick={() => askCancel(b)}>{busyRef === b.ref ? 'Sending…' : 'Request cancellation'}</button>
              </>
            )}
            <button type="button" className="btn ghost-dark small" onClick={() => onOpen({ ...b })}>Open booking</button>
            <button type="button" className="btn ghost-dark small" onClick={() => forget(b.ref)}>Remove from this device</button>
          </div>
        </article>
      ))}
      <form className="track find-booking" onSubmit={find}>
        <h4>Find my booking</h4>
        <p className="muted">Enter the phone number you booked with — it works on any phone or browser, and your reference is optional.</p>
        <div className="row">
          <input required type="tel" inputMode="tel" placeholder="Phone number, e.g. 0771234567" value={add.phone} onChange={(e) => setAdd({ ...add, phone: e.target.value })} aria-label="Phone number you booked with" />
          <input placeholder="Reference (optional) HB-AB12CD" value={add.ref} onChange={(e) => setAdd({ ...add, ref: e.target.value })} aria-label="Booking reference, optional" />
          <button className="btn dark" disabled={finding}>{finding ? 'Searching…' : 'Show my bookings'}</button>
        </div>
        {addErr && <p className="err" role="alert">{addErr}</p>}
      </form>
    </section>
  );
}

function Chat() {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState([{ role: 'assistant', content: 'Hello! Ask me about room availability, rates, check-in, payment or Haribol Square.' }]);
  const [text, setText] = useState('');
  const [wait, setWait] = useState(false);
  const end = useRef();
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs, open]);
  async function send(q) {
    const t = (q ?? text).trim();
    if (!t || wait) return;
    const next = [...msgs, { role: 'user', content: t }];
    setMsgs(next); setText(''); setWait(true);
    try { const d = await api('/api/chat', { method: 'POST', body: { messages: next.slice(1) } }); setMsgs([...next, { role: 'assistant', content: d.reply }]); }
    catch { setMsgs([...next, { role: 'assistant', content: 'Sorry, I could not answer just now. Please call 0766667484.' }]); }
    setWait(false);
  }
  return (
    <>
      <button className="chat-fab" onClick={() => setOpen(!open)} aria-label="Ask a question">{open ? '×' : 'Ask us'}</button>
      {open && (
        <div className="chat" role="dialog" aria-label="Assistant">
          <div className="chat-h">Haribol Square assistant</div>
          <div className="chat-b">
            {msgs.map((m, i) => <p key={i} className={m.role}>{m.content}</p>)}
            {wait && <p className="assistant">…</p>}
            {msgs.length === 1 && <div className="quick">{['Are rooms free next weekend?', 'What are the room rates?', 'How do I pay the advance?'].map((q) => <button key={q} onClick={() => send(q)}>{q}</button>)}</div>}
            <div ref={end} />
          </div>
          <form className="chat-f" onSubmit={(e) => { e.preventDefault(); send(); }}>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Type your question" />
            <button className="btn red small">Send</button>
          </form>
        </div>
      )}
    </>
  );
}
