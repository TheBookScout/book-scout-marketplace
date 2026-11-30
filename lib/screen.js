// Automatic adult-content screen — the owner's hard rule: no pornography,
// no adult material on the platform. Every seller listing's title and
// description pass through this screen before they can go live. Matches are
// whole-word (so "Essex" and "sextant" don't trip the word "sex") and the
// check is case-insensitive with common leetspeak/obfuscation folded back.

// Terms are matched on word boundaries against normalized text.
const BLOCKED_TERMS = [
  'porn', 'porno', 'pornography', 'pornographic', 'xxx', 'x-rated', 'x rated',
  'erotic', 'erotica', 'sex', 'sexual', 'sexuality', 'sexy', 'nude', 'nudes',
  'nudity', 'naked', 'playboy', 'penthouse', 'hustler', 'swinger', 'swingers',
  'fetish', 'bondage', 'bdsm', 'dominatrix', 'escort', 'escorts', 'hooker',
  'prostitute', 'prostitution', 'brothel', 'stripper', 'strippers',
  'adult entertainment', 'adult video', 'adult dvd', 'sex toy', 'sex toys',
  'dildo', 'vibrator', 'orgasm', 'orgy', 'threesome', 'kama sutra',
  'kamasutra', 'hardcore', 'softcore', 'smut', 'raunchy', 'lewd',
  'obscene', 'indecent exposure', 'pin-up erotica', 'girlie magazine',
];

function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
    .replace(/[@]/g, 'a')
    .replace(/[$]/g, 's')
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Returns { ok: true } or { ok: false, terms: [...] }.
function screenText(...fields) {
  const haystack = ' ' + normalize(fields.join(' ')) + ' ';
  const hits = [];
  for (const term of BLOCKED_TERMS) {
    const re = new RegExp(`(^|[^a-z0-9])${escapeRegExp(term)}([^a-z0-9]|$)`, 'i');
    if (re.test(haystack)) hits.push(term);
  }
  return hits.length ? { ok: false, terms: hits } : { ok: true, terms: [] };
}

module.exports = { screenText, BLOCKED_TERMS };
