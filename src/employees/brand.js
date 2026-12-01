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
/** The client's own colour, made just light or dark enough to read on the background (its hue kept). */
export function fitColour(c, ground, min = 3.2) {
  if (contrast(c, ground) >= min) return c;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  const h = d === 0 ? 0 : mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const l = (mx + mn) / 2, s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  return readable(Math.round(h * 60 + 360) % 360, s * 100, l * 100, ground, min, lum(ground) < 0.2 ? 2 : -2);
}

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

const FOOD = ['cafe', 'restaurant', 'bar', 'pub', 'fast_food', 'bakery', 'pastry'];
// Hues (0-360) that make food look good: tomato, paprika, chilli, saffron, honey, cherry, caramel, pistachio.
const APPETITE = [2, 8, 14, 22, 30, 38, 44, 350, 340, 95];
const FOOD_GROUNDS = { dark: [20, 28, 12, 350, 200], rich: [350, 8, 22, 28, 140, 160, 215, 280], bold: [12, 22, 36, 44, 4, 100], cream: [36, 42, 28, 50, 20] };
const OTHER_GROUNDS = { dark: [210, 230, 260, 160, 20], rich: [220, 240, 270, 300, 180, 150, 340], bold: [170, 200, 260, 320, 20, 90], cream: [30, 200, 140, 330, 50] };
const pickFrom = (r, list) => list[Math.floor(r() * list.length)];
function pickMood(r, food, avoid) {
  const w = food ? { dark: 0.26, rich: 0.32, bold: 0.18, cream: 0.24 } : { dark: 0.25, rich: 0.3, bold: 0.15, cream: 0.3 };
  const pool = Object.entries(w).filter(([m]) => !avoid.slice(0, 2).every((a) => a === m) || avoid.length < 2);
  let x = r() * pool.reduce((s, [, v]) => s + v, 0);
  for (const [m, v] of pool) { x -= v; if (x <= 0) return m; }
  return pool[0][0];
}

/**
 * A full look for one business. `avoid` holds the pairing keys of recent sites, so neighbours differ.
 * Returns { look, mood, fonts, colors, radius, particles, light, note }.
 */
export function makeBrand({ category, seed, pick = null, avoid = [], avoidMood = [], mood: wantMood = null }) {
  const r = rng(seed);
  const fitting = Object.entries(PAIRINGS).filter(([, p]) => p.fits.includes(category)).map(([k]) => k);
  const pool = fitting.length ? fitting : Object.keys(PAIRINGS);
  const fresh = pool.filter((k) => !avoid.includes(k));
  const look = PAIRINGS[pick] ? pick : (fresh.length ? fresh : pool)[Math.floor(r() * (fresh.length ? fresh : pool).length)];
  const p = PAIRINGS[look];
  const food = FOOD.includes(category);
  // The background: four families, so sites range from classic dark to deep colour, bold mid-tones and cream.
  const mood = ['dark', 'rich', 'bold', 'cream'].includes(wantMood) ? wantMood : pickMood(r, food, avoidMood);
  const groundHue = (food ? pickFrom(r, FOOD_GROUNDS[mood]) : pickFrom(r, OTHER_GROUNDS[mood])) + Math.round((r() - 0.5) * 16);
  // Accents: for food, the colours of appetite (tomato, paprika, saffron, honey, cherry, chilli); otherwise a wide wheel.
  const accentHue = food ? pickFrom(r, APPETITE) : (groundHue + 140 + Math.round(r() * 80)) % 360;
  // The second colour stays in the warm family next to the first, so prices and highlights never clash.
  const accent2Hue = food ? pickFrom(r, APPETITE.filter((h) => h !== 95 && Math.abs(h - accentHue) > 12 && Math.abs(h - accentHue) < 60)) ?? (accentHue + 25) % 360 : (accentHue + 30 + Math.round(r() * 40)) % 360;
  const G = {
    dark: () => [hex(groundHue, 18 + r() * 22, 4 + r() * 4), hex(groundHue, 16 + r() * 18, 9 + r() * 4)],
    rich: () => [hex(groundHue, 45 + r() * 30, 11 + r() * 6), hex(groundHue, 40 + r() * 25, 17 + r() * 6)],
    bold: () => [hex(groundHue, 50 + r() * 30, 40 + r() * 12), hex(groundHue, 45 + r() * 30, 34 + r() * 10)],
    cream: () => [hex(groundHue, 45 + r() * 35, 92 + r() * 4), hex(groundHue, 40 + r() * 30, 86 + r() * 4)],
  };
  const [bg, bg2] = G[mood]();
  const darkGround = lum(bg) < 0.2;
  const ink = darkGround ? readable(groundHue + 10, 30, 94, bg, 10, 1) : readable(groundHue, 35, 12, bg, 10, -1);
  const muted = darkGround ? readable(groundHue + 10, 18, 70, bg, 4.6, 2) : readable(groundHue, 20, 32, bg, 4.6, -2);
  const accent = darkGround ? readable(accentHue, 75 + r() * 20, 55 + r() * 10, bg, 3.2, 2) : mood === 'bold' ? readable(accentHue, 70 + r() * 25, 88, bg, 3.2, 2) : readable(accentHue, 75 + r() * 20, 40 + r() * 8, bg, 3.2, -2);
  const accent2 = darkGround || mood === 'bold' ? hex(accent2Hue, 75 + r() * 20, 72 + r() * 10) : hex(accent2Hue, 70 + r() * 25, 34 + r() * 8);
  const onAccent = contrast('#ffffff', accent) >= contrast('#111111', accent) ? '#ffffff' : '#111111';
  return {
    look,
    mood,
    note: p.note,
    fonts: { display: p.display, body: p.body },
    colors: { bg, bg2, ink, muted, accent, accent2, onAccent, soft: darkGround ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)', field: darkGround ? 'rgba(0,0,0,0.25)' : 'rgba(255,255,255,0.6)' },
    // Colour grading for photos and the video: warm and rich for food, clean for others.
    grade: food ? `saturate(${(1.12 + r() * 0.12).toFixed(2)}) contrast(1.06) brightness(1.02) sepia(${(0.04 + r() * 0.06).toFixed(2)})` : `saturate(${(1.02 + r() * 0.08).toFixed(2)}) contrast(1.04)`,
    radius: [4, 10, 18, 26][Math.floor(r() * 4)],
    particles: PARTICLES[category] || (r() < 0.5 ? 'none' : 'petals'),
    light: mood === 'cream' || ['dentist', 'optician', 'veterinary', 'fitness', 'car_repair', 'bicycle'].includes(category) ? 'cool' : r() < 0.85 ? 'warm' : 'none',
  };
}

/** Google Fonts link for a brand. */
export const fontsUrl = (b) => `https://fonts.googleapis.com/css2?${[b.fonts.display, b.fonts.body].filter((f, i, a) => a.indexOf(f) === i).map((f) => `family=${f.replace(/ /g, '+')}:wght@300;400;500;600;700`).join('&')}&display=swap`;
