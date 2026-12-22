// Places Andris searches in Latvia: Riga (and its districts, in andris.js), every town by name, or the whole
// country town by town. The main towns are listed here with an approximate centre and size, largest first;
// any other place is found by name on OpenStreetMap (Nominatim), limited to Latvia.

// [name, latitude, longitude, radius in km], largest first (the order "whole Latvia" goes in).
export const TOWNS = [
  ['Rīga', 56.9496, 24.1052, 0],
  ['Daugavpils', 55.8747, 26.5362, 6],
  ['Liepāja', 56.5047, 21.0108, 6],
  ['Jelgava', 56.6511, 23.7214, 5],
  ['Jūrmala', 56.9680, 23.7700, 9],
  ['Ventspils', 57.3894, 21.5644, 5],
  ['Rēzekne', 56.5099, 27.3332, 4],
  ['Valmiera', 57.5385, 25.4264, 4],
  ['Jēkabpils', 56.4990, 25.8574, 4],
  ['Ogre', 56.8162, 24.6140, 3],
  ['Tukums', 56.9669, 23.1553, 3],
  ['Cēsis', 57.3119, 25.2706, 3],
  ['Salaspils', 56.8614, 24.3499, 3],
  ['Kuldīga', 56.9677, 21.9680, 3],
  ['Sigulda', 57.1537, 24.8535, 3],
  ['Bauska', 56.4079, 24.1944, 3],
  ['Talsi', 57.2447, 22.5881, 3],
  ['Dobele', 56.6247, 23.2789, 3],
  ['Saldus', 56.6634, 22.4888, 3],
  ['Olaine', 56.7852, 23.9380, 3],
  ['Mārupe', 56.9060, 24.0460, 3],
  ['Ķekava', 56.8280, 24.2340, 3],
  ['Ādaži', 57.0750, 24.3230, 3],
  ['Saulkrasti', 57.2640, 24.4140, 3],
  ['Madona', 56.8539, 26.2170, 3],
  ['Smiltene', 57.4242, 25.9016, 2.5],
  ['Limbaži', 57.5133, 24.7136, 2.5],
  ['Aizkraukle', 56.6048, 25.2552, 2.5],
  ['Gulbene', 57.1777, 26.7527, 2.5],
  ['Ludza', 56.5460, 27.7190, 2.5],
  ['Krāslava', 55.8951, 27.1682, 2.5],
  ['Alūksne', 57.4224, 27.0466, 2.5],
  ['Balvi', 57.1313, 27.2658, 2.5],
  ['Preiļi', 56.2942, 26.7246, 2.5],
  ['Līvāni', 56.3539, 26.1759, 2.5],
  ['Valka', 57.7752, 26.0101, 2.5],
];

// Riga's own box (south, west, north, east), wider than a circle around its centre.
export const RIGA_BBOX = [56.85, 23.93, 57.09, 24.33];

/** Letters without Latvian marks, lower case: "Liepāja" → "liepaja". */
export const plain = (s) => String(s || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

/** A box around a centre: [south, west, north, east]. */
export function boxAround(lat, lon, km) {
  const dLat = km / 111;
  const dLon = km / (111 * Math.cos((lat * Math.PI) / 180));
  return [lat - dLat, lon - dLon, lat + dLat, lon + dLon].map((x) => Math.round(x * 10000) / 10000);
}

/** A listed town by any spelling (with or without marks, any case, also its Latvian case endings), or null. */
export function findTown(text) {
  const t = plain(text);
  // Longest names first, so "Saldus" never matches inside a longer word by accident; a word must start at the name.
  return [...TOWNS].sort((a, b) => b[0].length - a[0].length).find(([name]) => {
    const stem = plain(name).replace(/[aeisu]$/, '');
    return new RegExp(`(^|[^a-z])${stem}[a-z]{0,3}($|[^a-z])`).test(t);
  }) || null;
}

/** True when a request means the whole country. */
export const meansLatvia = (text) => /\b(all (over |of )?latvia|whole (of )?latvia|across latvia|in latvia|latvia\b|latvij|visa latvija|visā latvijā|all towns)/i.test(String(text || ''));

/** A town's box: from the list, else found by name on the map (Nominatim, Latvia only). */
export async function townBox(name, fetchImpl = fetch) {
  const listed = TOWNS.find(([n]) => plain(n) === plain(name));
  if (listed) return { label: listed[0], bbox: listed[3] ? boxAround(listed[1], listed[2], listed[3]) : RIGA_BBOX };
  const url = (process.env.NOMINATIM_URL || 'https://nominatim.openstreetmap.org/search') + '?' + new URLSearchParams({ q: name, countrycodes: 'lv', format: 'jsonv2', limit: '1' });
  const res = await fetchImpl(url, { headers: { 'User-Agent': 'OpenSignStudio-LeadScout/0.1 (student project)', Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const [hit] = await res.json();
  if (!hit?.boundingbox) return null;
  const [s, n, w, e] = hit.boundingbox.map(Number);
  return { label: hit.name || name, bbox: [s, w, n, e] };
}
