// Turns English into the sounds the Kokoro voice was trained on. The dictionaries and the rules for little words come from
// misaki (Apache-2.0, by hexgrad); what they don't know is sounded out, and the caller is told, so it can be respelled.

const VOWELS = new Set('AIOQWYaiuæɑɒɔəɛɜɪʊʌᵻ');
const DIGITS = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const ORDINAL = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };

export function numberWords(n) {
  if (n < 20) {
    return DIGITS[n];
  }
  if (n < 100) {
    return TENS[Math.floor(n / 10)] + (n % 10 ? ` ${DIGITS[n % 10]}` : '');
  }
  for (const [size, name] of [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million'], [1000, 'thousand'], [100, 'hundred']]) {
    if (n >= size) {
      const rest = n % size;
      return `${numberWords(Math.floor(n / size))} ${name}${rest ? ` ${numberWords(rest)}` : ''}`;
    }
  }
  return String(n);
}

const ordinalWords = (n) => {
  const words = numberWords(n).split(' ');
  const last = words.pop();
  return [...words, ORDINAL[last] ?? (last.endsWith('y') ? `${last.slice(0, -1)}ieth` : `${last}th`)].join(' ');
};

/** Numbers, money, percentages and signs as words. */
export function spellOut(text) {
  const plain = (raw) => raw.replace(/,/g, '');
  const amount = (raw) => {
    const [whole, part] = plain(raw).split('.');
    return numberWords(Number(whole)) + (part ? ` point ${[...part].map((digit) => DIGITS[Number(digit)]).join(' ')}` : '');
  };
  return text
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/([$£€₹])\s?(\d[\d,]*(?:\.\d+)?)(\s?(?:thousand|million|billion|trillion|k|m|bn|b)\b)?/gi, (_, sign, value, scale = '') => {
      const unit = { $: 'dollar', '£': 'pound', '€': 'euro', '₹': 'rupee' }[sign];
      const big = { k: ' thousand', m: ' million', b: ' billion', bn: ' billion' }[scale.trim().toLowerCase()] ?? scale;
      const cents = /^(\d[\d,]*)\.(\d\d)$/.exec(value);
      if (cents && !scale) {
        return `${numberWords(Number(plain(cents[1])))} ${unit}s ${numberWords(Number(cents[2]))}`;
      }
      return `${amount(value)}${big} ${unit}${plain(value) === '1' && !big ? '' : 's'}`;
    })
    .replace(/(\d[\d,]*(?:\.\d+)?)\s?%/g, (_, value) => `${amount(value)} percent`)
    .replace(/\b(\d+)(st|nd|rd|th)\b/gi, (_, value) => ordinalWords(Number(value)))
    .replace(/\b(1[1-9]|20)(\d\d)(s?)\b(?![,.]\d)/g, (whole, first, last, many) => {
      // 1969 is a year far more often than a count.
      if (first === '20' && Number(last) < 10) {
        return `two thousand${Number(last) ? ` ${numberWords(Number(last))}` : ''}${many}`;
      }
      const tail = last === '00' ? 'hundred' : Number(last) < 10 ? `oh ${numberWords(Number(last))}` : numberWords(Number(last));
      return `${numberWords(Number(first))} ${many ? tail.replace(/y$/, 'ies').replace(/([^s])$/, '$1s') : tail}`;
    })
    .replace(/\d[\d,]*(?:\.\d+)?/g, amount)
    .replace(/&/g, ' and ')
    .replace(/\s\+\s/g, ' plus ')
    .replace(/@/g, ' at ')
    .replace(/\s*[–—]\s*/g, ' — ');
}

function apply(sounds, stress) {
  const place = (mark) => {
    const at = [...sounds].findIndex((sound) => VOWELS.has(sound));
    return at < 0 ? sounds : [...sounds].toSpliced(at, 0, mark).join('');
  };
  const primary = sounds.includes('ˈ');
  const secondary = sounds.includes('ˌ');
  if (stress === null) {
    return sounds;
  }
  if (stress <= 0 && primary) {
    return sounds.replaceAll('ˌ', '').replaceAll('ˈ', 'ˌ');
  }
  if (!primary && !secondary) {
    return stress > 1 ? place('ˈ') : stress >= 0 ? place('ˌ') : sounds;
  }
  return stress >= 1 && !primary && secondary ? sounds.replaceAll('ˌ', 'ˈ') : sounds;
}

// Rough English spelling rules for names the dictionaries don't have. Longest match first.
const RULES = [
  ['tion', 'ʃən'], ['sion', 'ʒən'], ['ough', 'O'], ['augh', 'ɔ'], ['eigh', 'A'], ['tch', 'ʧ'], ['sch', 'sk'], ['igh', 'I'], ['ch', 'ʧ'], ['sh', 'ʃ'],
  ['th', 'θ'], ['ph', 'f'], ['wh', 'w'], ['ck', 'k'], ['ng', 'ŋ'], ['qu', 'kw'], ['gh', 'ɡ'], ['kn', 'n'], ['wr', 'ɹ'], ['ee', 'i'], ['ea', 'i'],
  ['oo', 'u'], ['ou', 'W'], ['ow', 'W'], ['oi', 'Y'], ['oy', 'Y'], ['ai', 'A'], ['ay', 'A'], ['au', 'ɔ'], ['aw', 'ɔ'], ['ie', 'i'], ['ei', 'A'],
  ['ey', 'i'], ['oa', 'O'], ['ue', 'u'], ['ar', 'ɑɹ'], ['er', 'əɹ'], ['ir', 'ɜɹ'], ['or', 'ɔɹ'], ['ur', 'ɜɹ'],
  ['a', 'æ'], ['b', 'b'], ['c', 'k'], ['d', 'd'], ['e', 'ɛ'], ['f', 'f'], ['g', 'ɡ'], ['h', 'h'], ['i', 'ɪ'], ['j', 'ʤ'], ['k', 'k'], ['l', 'l'],
  ['m', 'm'], ['n', 'n'], ['o', 'ɑ'], ['p', 'p'], ['q', 'k'], ['r', 'ɹ'], ['s', 's'], ['t', 't'], ['u', 'ʌ'], ['v', 'v'], ['w', 'w'], ['x', 'ks'], ['y', 'i'], ['z', 'z'],
];
const LONG = { a: 'A', e: 'i', i: 'I', o: 'O', u: 'u' };

function soundOut(word) {
  let rest = word.toLowerCase();
  let sounds = '';
  while (rest) {
    // A vowel, one consonant and a silent e at the end: the vowel says its name.
    const silent = /^([aeiou])([^aeiouwxy])e$/.exec(rest);
    if (silent) {
      return apply(sounds + LONG[silent[1]] + (RULES.find(([letters]) => letters === silent[2])?.[1] ?? ''), 2);
    }
    if (rest === 'e' && sounds) {
      break;
    }
    const open = /^([aeiou])$/.exec(rest);
    if (open) {
      sounds += rest === 'a' ? 'ə' : LONG[rest];
      break;
    }
    const doubled = /^([bcdfgklmnprstz])\1/.exec(rest);
    const rule = RULES.find(([letters]) => rest.startsWith(letters));
    sounds += /^c[eiy]/.test(rest) ? 's' : (rule?.[1] ?? '');
    rest = rest.slice(doubled ? 2 : (rule?.[0].length ?? 1));
  }
  return apply(sounds, 2);
}

export function makeReader(gold, silver) {
  const find = (word) => {
    for (const book of [gold, silver]) {
      for (const form of [word, word.toLowerCase(), word[0].toUpperCase() + word.slice(1).toLowerCase()]) {
        if (Object.hasOwn(book, form)) {
          return book[form];
        }
      }
    }
    return null;
  };
  const letters = (word) => [...word].map((letter) => gold[letter.toUpperCase()] ?? '').join('');
  const plural = (stem) => (/[ptkfθ]$/.test(stem) ? `${stem}s` : /[szʃʒʧʤ]$/.test(stem) ? `${stem}ᵻz` : `${stem}z`);
  const past = (stem) => (/[pkfθʃsʧ]$/.test(stem) ? `${stem}t` : /d$/.test(stem) ? `${stem}ᵻd` : /t$/.test(stem) ? `${stem.slice(0, -1)}ɾᵻd` : `${stem}d`);

  function lookUp(word, before, after) {
    const entry = find(word);
    if (entry === null) {
      return null;
    }
    if (typeof entry === 'string') {
      return entry;
    }
    // Words with two readings (record, live, use): the word in front usually decides.
    const verb = /^(to|will|can|could|would|should|must|may|might|don't|didn't|doesn't|won't|can't|let's|i|you|we|they|and)$/i.test(before);
    const noun = /^(a|an|the|this|that|these|those|my|your|his|her|its|our|their|no|new|first|every|one|of)$/i.test(before);
    if (/^(read|used)$/i.test(word) && word.toLowerCase() === 'used' && /^to$/i.test(after) && entry.VBD) {
      return entry.VBD;
    }
    return (verb && entry.VERB) || (noun && entry.NOUN) || entry.DEFAULT;
  }

  function word(raw, before, after, vowelNext, unknown) {
    const lower = raw.toLowerCase();
    const little = {
      a: 'ɐ', an: 'ɐn', the: vowelNext ? 'ði' : 'ðə', to: vowelNext === null ? 'tu' : vowelNext ? 'tʊ' : 'tə', in: vowelNext === null ? 'ˈɪn' : 'ɪn', i: 'ˌI',
    }[lower];
    if (little && (raw === lower || raw === raw[0].toUpperCase() + lower.slice(1) || lower === 'i')) {
      return little;
    }
    const stress = raw === lower ? null : raw === raw.toUpperCase() && raw.length > 1 ? 2 : 0.5;
    let sounds = lookUp(raw, before, after);
    if (sounds === null && /'s$/i.test(raw)) {
      const stem = lookUp(raw.slice(0, -2), before, after);
      sounds = stem && plural(stem);
    }
    if (sounds === null && /s$/i.test(lower) && lower.length > 3) {
      const stem = lookUp(raw.slice(0, -1), before, after) ?? (/ies$/.test(lower) ? lookUp(`${raw.slice(0, -3)}y`, before, after) : /es$/.test(lower) ? lookUp(raw.slice(0, -2), before, after) : null);
      sounds = stem && plural(stem);
    }
    if (sounds === null && /ed$/.test(lower) && lower.length > 4) {
      const stem = lookUp(raw.slice(0, -1), before, after) ?? lookUp(raw.slice(0, -2), before, after) ?? lookUp(raw.slice(0, -3), before, after);
      sounds = stem && past(stem);
    }
    if (sounds === null && /ing$/.test(lower) && lower.length > 5) {
      const stem = lookUp(raw.slice(0, -3), before, after) ?? lookUp(`${raw.slice(0, -3)}e`, before, after) ?? lookUp(raw.slice(0, -4), before, after);
      sounds = stem && `${stem}ɪŋ`;
    }
    if (sounds) {
      return apply(sounds, stress);
    }
    // NATO is in the books; GPU is said letter by letter.
    if (raw === raw.toUpperCase() && raw.length <= 5) {
      return letters(raw).replaceAll('ˈ', 'ˌ').replace(/ˌ(?=[^ˌ]*$)/, 'ˈ');
    }
    // Two words written as one: YouTubers, HyperFrames.
    const parts = raw.match(/[A-Z]?[a-z]+|[A-Z]+(?![a-z])/g) ?? [];
    if (parts.length > 1) {
      return parts.map((part) => word(part, '', '', null, unknown)).join('');
    }
    unknown.add(raw);
    return soundOut(raw);
  }

  /** The sounds of a sentence. [Rout](/ɹˈWt/) says a word a certain way. */
  return function read(text) {
    const unknown = new Set();
    const [given, names] = [[], []];
    const marked = text.replace(/\[([^\]]+)\]\(\/([^)]*)\/\)/g, (_, name, sounds) => `\u0001${names.push(name) && given.push(sounds) - 1}\u0001`);
    const tokens = spellOut(marked.replace(/\u0001(\d+)\u0001/g, (_, index) => ` \u0001${String.fromCharCode(97 + Number(index))} `)).match(/\u0001[a-z]|[A-Za-z]+(?:'[A-Za-z]+)*|[;:,.!?—…"()]/g) ?? [];
    const isWord = (token) => /^[A-Za-z\u0001]/.test(token ?? '');
    const said = new Array(tokens.length);
    let next = null;
    for (let i = tokens.length - 1; i >= 0; i--) {
      const token = tokens[i];
      if (token[0] === '\u0001') {
        said[i] = given[token.charCodeAt(1) - 97];
      } else if (isWord(token)) {
        const before = isWord(tokens[i - 1]) ? tokens[i - 1] : '';
        const after = isWord(tokens[i + 1]) ? tokens[i + 1] : '';
        said[i] = word(token, before, after, next, unknown);
      } else {
        said[i] = token;
        next = /[()"]/.test(token) ? next : null;
        continue;
      }
      const first = [...said[i]].find((sound) => sound !== 'ˈ' && sound !== 'ˌ');
      next = first ? VOWELS.has(first) || first === 'ɐ' : null;
    }
    // Every word with the place where its sounds begin, so that somebody who knows how long each sound lasts knows when it is said.
    const words = [];
    let sounds = '';
    said.forEach((sound, i) => {
      const gap = (isWord(tokens[i]) && sounds) || tokens[i] === '—' ? ' ' : '';
      if (isWord(tokens[i])) {
        words.push({ text: tokens[i][0] === '\u0001' ? names[tokens[i].charCodeAt(1) - 97] : tokens[i], from: sounds.length + gap.length, to: sounds.length + gap.length + sound.length });
      }
      sounds += gap + sound;
    });
    return { sounds: /[.!?…]$/.test(sounds) ? sounds : `${sounds}.`, unknown: [...unknown], words };
  };
}
