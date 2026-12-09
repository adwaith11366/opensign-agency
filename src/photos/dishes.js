// Photos by subject (src/photos/dishes.json: free Unsplash photos of pizza, pasta, burgers, sushi, nails, haircuts
// and 80 more), so a section about pasta shows pasta and a hair salon shows haircuts. Each entry is
// "photo id|photographer|page slug|description".

import { readFileSync } from 'node:fs';

const RAW = JSON.parse(readFileSync(new URL('./dishes.json', import.meta.url), 'utf8'));
export const SUBJECTS = Object.keys(RAW);

const entry = (subject) => (s) => {
  const [id, by, slug, alt] = s.split('|');
  return { src: `https://images.unsplash.com/photo-${id}`, id, by, subject, alt, source: `https://unsplash.com/photos/${slug || id}`, licence: 'Unsplash licence' };
};
export const subjectPhotos = (subject) => (RAW[subject] || []).map(entry(subject));

// A dish's name (English, Latvian or Russian) to the subject whose photos show it. Specific dishes first.
const DISH = [
  [/tiramis/i, 'tiramisu'], [/cheesecake|siera ?kūk|чизкейк/i, 'cheesecake'], [/brownie/i, 'brownie'], [/cupcake|kēksiņ/i, 'cupcake'], [/macaron/i, 'macarons'],
  [/donut|doughnut|virtul|пончик/i, 'donut'], [/cinnamon|kanēļ|\bbun\b|maizīt|булоч/i, 'cinnamon-roll'], [/croissant|kruasān|круасс/i, 'croissant'],
  [/ice ?cream|gelato|saldējum|мороженое|sorbet/i, 'ice-cream'], [/chocolate cake|šokolādes kūk|шоколадн.* торт/i, 'chocolate-cake'], [/cake|kūk|torte|торт|pie\b|pīrāg|пирог|tart\b/i, 'cake-slice'],
  [/pancake|pankūk|блин|crepe|crêpe/i, 'pancakes'], [/waffle|vafel|вафл/i, 'waffles'], [/benedict/i, 'eggs-benedict'], [/omelet|omlet|омлет|scrambled|\bolu\b/i, 'omelette'],
  [/avocado|avokado/i, 'avocado-toast'], [/breakfast|brokast|brunch|завтрак/i, 'breakfast-plate'], [/bagel|beigel/i, 'bagel'], [/quiche|kiš/i, 'quiche'],
  [/pizza|pica|пицц|margherita|pepperoni|calzone/i, 'pizza'], [/lasagn|лазань/i, 'lasagna'], [/risott|ризотт/i, 'risotto'],
  [/spaghetti|carbonara|bolognese|spageti|спагетти/i, 'spaghetti'], [/pasta|penne|tagliatelle|fettuccine|ravioli|linguine|gnocchi|makaron|паст/i, 'pasta'],
  [/burger|бургер/i, 'burger'], [/fries|frī|картофель фри|chips|potato|kartupe/i, 'fries'], [/hot ?dog|sausage|desiņ|сосиск|колбас/i, 'hot-dog'],
  [/wings|spārniņ|крылыш/i, 'chicken-wings'], [/fried chicken|nuggets|strips|tender/i, 'fried-chicken'], [/chicken|vista|vistas|курин|курица/i, 'grilled-chicken'],
  [/sushi|suši|суши|maki|nigiri|sashimi|roll\b|роллы/i, 'sushi'], [/poke/i, 'poke-bowl'], [/ramen|рамен/i, 'ramen'], [/pad thai/i, 'pad-thai'],
  [/noodle|nūdel|лапш|udon|pho\b|wok/i, 'noodles'], [/dim sum|bao\b|gyoza/i, 'dim-sum'], [/dumpling|pelmeņ|пельмен|vareniki|вареник|momo|khinkal|хинкал/i, 'dumplings'],
  [/curry|karij|карри|masala|tikka|korma|\bdal\b/i, 'curry'], [/falafel|hummus|фалафел/i, 'falafel'], [/shawarma|шаурм|wrap|doner|döner|дёнер/i, 'shawarma'],
  [/kebab|kebabs|šašlik|шашлык|кебаб|skewer|souvlaki|gyros/i, 'kebab'], [/taco/i, 'tacos'], [/burrito|quesadilla/i, 'burrito'],
  [/salmon|lasis|лосос/i, 'grilled-salmon'],
  [/shrimp|prawn|garnel|кревет/i, 'shrimp'], [/oyster|austr|устриц/i, 'oysters'], [/seafood|mussel|mīdij|мид|jūras velt|морепродукт|crab|lobster/i, 'seafood-platter'],
  [/fish|zivs|zivi|рыб|\bcod\b|mencs|trout|forele/i, 'fish-dish'], [/steak|стейк|beef|liellop|говядин|ribeye|sirloin|bbq|grill/i, 'steak'],
  [/soup|zup|суп|bor[sš][cč]|борщ|solyanka|soljank|солянк|broth|buljon/i, 'soup'],
  [/salad|salāti|салат|caesar|cēzar/i, 'salad'], [/vegan|vegetār|bowl|bļod/i, 'buddha-bowl'], [/sandwich|sendvič|сэндвич|бутерброд|panini|toast|tost|club\b/i, 'sandwich'],
  [/bread|maize|хлеб|sourdough|baguette|bageta/i, 'bread-loaf'], [/dessert|deserts|saldie|десерт|sweets/i, 'cake-slice'], [/bakery|pastr|konditor|выпечк/i, 'croissant'],
  [/matcha/i, 'matcha'], [/tea\b|tēja|чай|chai/i, 'tea-cup'], [/smoothie|смузи/i, 'smoothie'], [/juice|sula|сок|lemonade|limonād/i, 'fresh-juice'],
  [/hot chocolate|cocoa|kakao|какао|горячий шоколад/i, 'hot-chocolate'], [/iced|frappe|cold brew|ledus/i, 'iced-coffee'], [/espresso|ristretto|americano|эспрессо|doppio/i, 'espresso'],
  [/cappuccino|latte|flat white|kapučīn|капучино|латте|coffee|kafija|кофе|mocha|macchiato|\braf\b|раф/i, 'cappuccino'],
  [/cocktail|kokteil|коктейл|mojito|spritz|negroni|margarita/i, 'cocktail'], [/wine|vīns|вино/i, 'red-wine'], [/beer|alus|пиво|\bale\b|lager|ipa\b/i, 'craft-beer'],
  // Salons and studios.
  [/beard|bārd|бород|shave|skūš|бритьё|barber|bārddzin|барбер/i, 'barber-beard'], [/colou?r|krāsoš|окрашив|balayage|highlight|ombre|tonēš/i, 'hair-coloring'],
  [/blow ?dry|fēn|укладк|styling|ieveidoš|updo|frizūr/i, 'hair-styling'], [/haircut|cut\b|griezum|стрижк|frizier|парикмах/i, 'haircut'],
  [/pedicure|pedikīr|педикюр/i, 'pedicure'], [/nail art|nagu dizain|дизайн ногт/i, 'nail-art'], [/manicure|manikīr|маникюр|nail|nag|ногт|gel polish|shellac/i, 'manicure'],
  [/lash|skrop|ресниц/i, 'eyelash-extensions'], [/brow|uzac|бров/i, 'eyelash-extensions'], [/make-?up|grim|макияж/i, 'makeup-artist'],
  [/facial|sejas|лиц|peel|piling|skin|āda|кож/i, 'facial-treatment'], [/massage|masāž|массаж/i, 'massage-therapy'], [/spa\b|спа|sauna|pirts/i, 'spa-treatment'],
];

/** The subject whose photos show this dish or service, or null. */
export function dishSubject(text) {
  const t = String(text || '');
  return DISH.find(([re]) => re.test(t))?.[1] || null;
}

// What a kind of business shows in its general photos (story, steps, trail, social).
const CUISINES = [
  [/pizza/, ['pizza', 'pizza', 'pasta', 'restaurant-patio']], [/italian/, ['pasta', 'pizza', 'spaghetti', 'risotto', 'lasagna', 'tiramisu', 'red-wine']],
  [/burger|american/, ['burger', 'burger', 'fries', 'chicken-wings', 'craft-beer']], [/chicken|wings/, ['fried-chicken', 'chicken-wings', 'fries', 'burger']], [/hot_?dog/, ['hot-dog', 'fries', 'burger']],
  [/sushi|japanese/, ['sushi', 'sushi', 'ramen', 'poke-bowl']], [/poke|hawai/, ['poke-bowl', 'sushi', 'buddha-bowl']], [/ramen|noodle|vietnam|korean/, ['ramen', 'noodles', 'dumplings']],
  [/chinese|dim_?sum/, ['dumplings', 'dim-sum', 'noodles']], [/thai/, ['pad-thai', 'curry', 'noodles']], [/indian|curry|nepal|pakistan/, ['curry', 'curry', 'dumplings']],
  [/asian|wok|orient/, ['noodles', 'dumplings', 'sushi', 'curry']], [/kebab|turkish|doner|shawarma/, ['kebab', 'shawarma', 'falafel', 'fries']],
  [/lebanese|arab|middle_eastern|falafel|greek|mediterranean/, ['falafel', 'kebab', 'shawarma', 'salad']], [/mexican|tex|taco|burrito/, ['tacos', 'burrito']],
  [/steak|grill|barbecue|bbq|meat/, ['steak', 'steak', 'grilled-chicken', 'restaurant-table']], [/fish|seafood|sea_?food|oyster/, ['fish-dish', 'grilled-salmon', 'seafood-platter', 'shrimp', 'oysters']],
  [/vegan|vegetarian|healthy|salad/, ['vegan-food', 'buddha-bowl', 'salad', 'smoothie']], [/breakfast|brunch/, ['pancakes', 'eggs-benedict', 'avocado-toast', 'breakfast-plate', 'omelette']],
  [/pancake|crepe|waffle/, ['pancakes', 'waffles']], [/sandwich|bagel|deli/, ['sandwich', 'bagel']], [/soup/, ['soup']], [/dumpling|pelmen|russian|ukrainian|georgian/, ['dumplings', 'soup', 'kebab']],
  [/cake|dessert|pastry|patisserie/, ['cake-slice', 'cheesecake', 'macarons', 'chocolate-cake', 'tiramisu']], [/ice_?cream|gelato|frozen_yogurt/, ['ice-cream', 'ice-cream', 'waffles']],
  [/donut/, ['donut', 'cinnamon-roll']], [/(^|[^s])tea|bubble/, ['tea-cup', 'matcha']], [/juice|smoothie/, ['smoothie', 'fresh-juice']], [/coffee/, ['cappuccino', 'espresso', 'iced-coffee']],
];
const KIND = {
  cafe: ['cappuccino', 'espresso', 'croissant', 'cake-slice', 'cinnamon-roll', 'cozy-cafe-interior', 'cafe-terrace', 'cafe-seating', 'sandwich', 'iced-coffee'],
  bakery: ['bread-loaf', 'croissant', 'cinnamon-roll', 'bagel', 'donut', 'cake-slice'],
  pastry: ['cake-slice', 'cheesecake', 'macarons', 'chocolate-cake', 'cupcake', 'tiramisu', 'brownie', 'croissant'],
  ice_cream: ['ice-cream', 'ice-cream', 'waffles'],
  restaurant: ['steak', 'soup', 'fish-dish', 'salad', 'pasta', 'grilled-salmon', 'restaurant-dining-room', 'restaurant-table', 'restaurant-patio'],
  fast_food: ['burger', 'pizza', 'kebab', 'fries', 'hot-dog', 'shawarma', 'fried-chicken'],
  bar: ['cocktail', 'red-wine', 'craft-beer'], pub: ['craft-beer', 'craft-beer', 'cocktail', 'fries'],
  hairdresser: ['haircut', 'hair-coloring', 'hair-styling', 'blowout-hair', 'hair-salon-chair', 'hair-wash-salon', 'beauty-salon-interior'],
  beauty: ['facial-treatment', 'manicure', 'makeup-artist', 'eyelash-extensions', 'skincare-products', 'beauty-salon-interior', 'hair-styling'],
  massage: ['massage-therapy', 'spa-treatment', 'facial-treatment', 'skincare-products'],
};
// For salons, the name or map tags say which kind (a nail studio, a barber, a spa).
const SALON = [
  [/barber|bārddzin|барбер|men'?s/i, ['barber-beard', 'barbershop-interior', 'haircut', 'barber-beard']],
  [/nail|nag|ногт|manicure|manik/i, ['manicure', 'nail-art', 'pedicure', 'manicure']],
  [/lash|brow|skrop|uzac|ресниц|бров/i, ['eyelash-extensions', 'eyebrows', 'makeup-artist']],
  [/spa|massage|masāž|массаж|wellness/i, ['massage-therapy', 'spa-treatment', 'facial-treatment']],
  [/make-?up|cosmetic|kosmēt|skin|facial/i, ['facial-treatment', 'makeup-artist', 'skincare-products']],
  [/hair|frizēt|frizier|salon|салон|парикмах/i, KIND.hairdresser],
];

/** The photo subjects for a business, most fitting first. Empty when the library has none for its kind. */
export function businessSubjects({ category, cuisine = '', name = '', beauty = '' }) {
  const out = [];
  if (['hairdresser', 'beauty', 'massage'].includes(category)) {
    const hit = SALON.find(([re]) => re.test(`${name} ${beauty}`));
    if (hit) out.push(...hit[1]);
  } else {
    // The cuisine on its map listing (or a dish in its name) decides; a pizzeria shows pizza, not steak.
    const c = `${cuisine || ''} ${String(name || '').toLowerCase()}`.toLowerCase();
    for (const [re, list] of CUISINES) if (re.test(c)) out.push(...list);
  }
  // Cafes and bakeries keep their own things too (a coffee place with cake still shows its room and pastries).
  if (!out.length || ['cafe', 'bakery', 'pastry'].includes(category)) out.push(...(KIND[category] || []));
  // Food places always show a table to sit at too.
  if (['cafe', 'restaurant', 'pastry', 'bakery'].includes(category) && !out.some((s) => /seating|terrace|patio|interior|dining|table/.test(s))) out.push(category === 'cafe' ? 'cafe-seating' : 'restaurant-table');
  return [...new Set(out)].filter((s) => RAW[s]?.length);
}

/**
 * A picker that hands out photos of the given subjects without repeats on one site.
 * take(subject) returns a photo of that subject (or null); any() takes the next one from the business's subjects in turn.
 */
export function subjectPicker(subjects, r, avoid = new Set()) {
  const used = new Set(avoid);
  const decks = new Map();
  const deck = (s) => {
    if (!decks.has(s)) decks.set(s, subjectPhotos(s).map((p) => [p, r()]).sort((a, b) => a[1] - b[1]).map((x) => x[0]));
    return decks.get(s);
  };
  const take = (s) => {
    const p = deck(s).find((x) => !used.has(x.id));
    if (p) used.add(p.id);
    return p || null;
  };
  let turn = 0;
  const any = () => {
    for (let i = 0; i < subjects.length; i++) {
      const p = take(subjects[(turn + i) % subjects.length]);
      if (p) { turn = (turn + i + 1) % subjects.length; return p; }
    }
    return null;
  };
  return { take, any, used };
}

/** Whether there is a real photo for this thing: one of theirs named for it, or a library photo of that subject. */
export function hasPhotoFor(thing, materials = []) {
  const t = String(thing || '').toLowerCase().trim();
  if (!t) return true;
  if (/\blogo(s)?\b|logotip|логотип/.test(t)) return materials.some((m) => m.role === 'logo');
  const own = materials.some((m) => { const a = String(m.alt || '').toLowerCase().trim(); return a && (a.includes(t) || t.includes(a)); });
  if (own) return true;
  const subject = dishSubject(thing);
  return Boolean(subject && subjectPhotos(subject).length);
}

