// Liva's design system: every website gets its own palette, font pair, corners, particles and light,
// chosen for the kind of business and varied so two sites rarely look alike.

// Font pairs (Google Fonts). The first eleven are from the master prompt; the rest cover non-food businesses.
export const PAIRINGS = {
  roastery: { display: 'Fraunces', body: 'Inter', fits: ['cafe'], hues: [24, 32, 18], note: 'espresso brown and caramel' },
  izakaya: { display: 'Shippori Mincho', body: 'Zen Kaku Gothic New', fits: ['restaurant', 'fast_food'], hues: [8, 0, 355], note: 'ink black, vermilion, warm paper' },
  trattoria: { display: 'Playfair Display', body: 'Work Sans', fits: ['restaurant', 'fast_food', 'pub'], hues: [6, 120, 14], note: 'tomato red, basil green, flour white' },
  patisserie: { display: 'Cormorant Garamond', body: 'Karla', fits: ['bakery', 'pastry', 'cafe', 'florist'], hues: [36, 330, 28], note: 'butter cream, crust brown, berry' },
  taqueria: { display: 'Rubik Mono One', body: 'Rubik', fits: ['fast_food', 'restaurant', 'bar'], hues: [40, 95, 16], note: 'marigold, agave green, terracotta' },
  spice: { display: 'Yatra One', body: 'Mukta', fits: ['restaurant', 'fast_food'], hues: [32, 185, 110], note: 'saffron, deep teal, cardamom green' },
  street: { display: 'DM Serif Display', body: 'DM Sans', fits: ['restaurant', 'cafe', 'fast_food'], hues: [75, 2, 130], note: 'lemongrass, chilli red, banana-leaf green' },
  lounge: { display: 'Italiana', body: 'Jost', fits: ['bar', 'pub', 'beauty', 'massage', 'guest_house'], hues: [225, 42, 260], note: 'midnight navy, brass, smoke' },
  brunch: { display: 'Young Serif', body: 'Manrope', fits: ['cafe', 'bakery', 'restaurant', 'guest_house'], hues: [100, 45, 30], note: 'sage, egg yolk, linen' },
  diner: { display: 'Anton', body: 'Barlow', fits: ['fast_food', 'pub', 'car_repair', 'fitness', 'bicycle'], hues: [2, 46, 210], note: 'ketchup red, mustard, chrome' },
  gelato: { display: 'Gloock', body: 'Nunito', fits: ['pastry', 'bakery', 'cafe', 'gift'], hues: [95, 340, 40], note: 'pistachio, raspberry, cream' },
  atelier: { display: 'Bodoni Moda', body: 'Figtree', fits: ['hairdresser', 'beauty', 'clothes', 'jewelry', 'shoes', 'tailor'], hues: [345, 30, 280], note: 'rose, champagne, plum' },
  studio: { display: 'Syne', body: 'Outfit', fits: ['tattoo', 'fitness', 'bicycle', 'clothes', 'furniture'], hues: [150, 270, 12], note: 'acid green, violet, coral' },
  clinic: { display: 'Instrument Serif', body: 'Instrument Sans', fits: ['dentist', 'optician', 'veterinary', 'massage'], hues: [190, 160, 210], note: 'clean teal, mint, sky' },
  workshop: { display: 'Archivo Black', body: 'Archivo', fits: ['car_repair', 'bicycle', 'furniture', 'tailor'], hues: [28, 205, 50], note: 'safety orange, steel blue, brass' },
  garden: { display: 'Lora', body: 'Nunito Sans', fits: ['florist', 'pet', 'veterinary', 'gift', 'guest_house'], hues: [140, 90, 330], note: 'leaf green, moss, petal pink' },
  nordic: { display: 'Fraunces', body: 'Plus Jakarta Sans', fits: ['furniture', 'gift', 'cafe', 'guest_house', 'jewelry'], hues: [210, 30, 15], note: 'birch, slate, rust' },
};

// What the particles in the hero should be for each kind of business (master prompt table).
export const PARTICLES = {
  cafe: 'steam', restaurant: 'steam', fast_food: 'embers', bakery: 'flour', pastry: 'petals', bar: 'bubbles', pub: 'bubbles',
  florist: 'petals', beauty: 'petals', hairdresser: 'petals', massage: 'steam', gift: 'petals', jewelry: 'petals',
};

// Seeded random numbers, so the same business always gets the same look until the Boss asks for a new one.
export function rng(seed) {
  let s = 0;
  for (const ch of String(seed)) s = (s * 31 + ch.charCodeAt(0)) >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const hex = (h, s, l) => {
  h = ((h % 360) + 360) % 360; s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
  return `#${[f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
};
const lum = (c) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

/** Walk a colour's lightness until it reads on the ground with at least `min` contrast. */
function readable(h, s, l, ground, min, step) {
  for (let i = 0; i < 60; i++) {
    const c = hex(h, s, l);
    if (contrast(c, ground) >= min) return c;
    l = Math.max(0, Math.min(100, l + step));
  }
  return step > 0 ? '#ffffff' : '#000000';
}

/**
 * A full look for one business. `avoid` holds the pairing keys of recent sites, so neighbours differ.
 * Returns { look, mood, fonts, colors, radius, particles, light, note }.
 */
export function makeBrand({ category, seed, pick = null, avoid = [] }) {
  const r = rng(seed);
  const fitting = Object.entries(PAIRINGS).filter(([, p]) => p.fits.includes(category)).map(([k]) => k);
  const pool = fitting.length ? fitting : Object.keys(PAIRINGS);
  const fresh = pool.filter((k) => !avoid.includes(k));
  const look = PAIRINGS[pick] ? pick : (fresh.length ? fresh : pool)[Math.floor(r() * (fresh.length ? fresh : pool).length)];
  const p = PAIRINGS[look];
  const [h1, h2, h3] = p.hues.map((h) => h + Math.round((r() - 0.5) * 24));
  // Mostly dark (the cinematic hero blends into it), sometimes a warm light ground.
  const mood = r() < 0.28 ? 'light' : 'dark';
  const bg = mood === 'dark' ? hex(h1, 18 + r() * 22, 4 + r() * 5) : hex(h1 + 20, 30 + r() * 30, 93 + r() * 3);
  const bg2 = mood === 'dark' ? hex(h1, 16 + r() * 18, 9 + r() * 4) : hex(h1 + 20, 25 + r() * 25, 88 + r() * 3);
  const ink = mood === 'dark' ? readable(h1 + 15, 25, 92, bg, 12, 1) : readable(h1, 30, 12, bg, 12, -1);
  const muted = mood === 'dark' ? readable(h1 + 10, 14, 64, bg, 4.8, 2) : readable(h1, 14, 38, bg, 4.8, -2);
  const accentL = mood === 'dark' ? 52 + r() * 14 : 36 + r() * 10;
  const accent = readable(h2, 55 + r() * 30, accentL, bg, 3.2, mood === 'dark' ? 2 : -2);
  const accent2 = mood === 'dark' ? hex(h3, 60 + r() * 25, 72 + r() * 10) : hex(h3, 55 + r() * 25, 30 + r() * 10);
  const onAccent = contrast('#ffffff', accent) >= contrast('#111111', accent) ? '#ffffff' : '#111111';
  return {
    look,
    mood,
    note: p.note,
    fonts: { display: p.display, body: p.body },
    colors: { bg, bg2, ink, muted, accent, accent2, onAccent, soft: mood === 'dark' ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.07)', field: mood === 'dark' ? 'rgba(0,0,0,0.25)' : 'rgba(255,255,255,0.7)' },
    radius: [4, 10, 18, 26][Math.floor(r() * 4)],
    particles: PARTICLES[category] || (r() < 0.5 ? 'none' : 'petals'),
    light: mood === 'light' || ['dentist', 'optician', 'veterinary', 'fitness', 'car_repair', 'bicycle'].includes(category) ? 'cool' : r() < 0.85 ? 'warm' : 'none',
  };
}

/** Google Fonts link for a brand. */
export const fontsUrl = (b) => `https://fonts.googleapis.com/css2?${[b.fonts.display, b.fonts.body].filter((f, i, a) => a.indexOf(f) === i).map((f) => `family=${f.replace(/ /g, '+')}:wght@300;400;500;600;700`).join('&')}&display=swap`;
