// Data minimisation for the guest login (a lecturer or visitor): every API answer it gets is passed through
// maskForGuest, so email addresses and phone numbers of businesses, clients and guests are never shown in full,
// wherever they appear (lists, message text, logs). "info@abele.lv" becomes "i•••@•••.lv", "+371 2612 3456"
// becomes "+371 •••• ••56". Addresses are masked, not removed, so the pages still make sense.

const EMAIL = /([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@[A-Za-z0-9.-]+\.([A-Za-z]{2,})/g;
// International numbers written with a plus, as businesses list them (dates and ids never start with "+").
const PHONE = /\+(\d{1,3})[\d\s().-]{6,}(\d{2})\b/g;
const PHONE_KEYS = /^(phone|mobile|tel|telephone|contact|contactPhone|whatsapp|ip)$/i;

export const maskEmail = (s) => String(s).replace(EMAIL, (_, first, tld) => `${first}•••@•••.${tld}`);
export const maskPhone = (s) => String(s).replace(PHONE, (_, cc, last) => `+${cc} •••• ••${last}`);
const maskText = (s) => maskPhone(maskEmail(s));
// In a phone (or IP) field: every digit but the last two.
const maskDigits = (s) => maskEmail(s).replace(/\d(?=(?:\D*\d){2})/g, '•');

export function maskForGuest(value, key = '') {
  if (value == null) return value;
  if (typeof value === 'string') return PHONE_KEYS.test(key) ? maskDigits(value) : maskText(value);
  if (Array.isArray(value)) return value.map((v) => maskForGuest(v, key));
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = maskForGuest(v, k);
    return out;
  }
  return value;
}
