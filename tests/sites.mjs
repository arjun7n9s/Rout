// What the web asks of the page engine, measured instead of guessed.
// Fetches one page from each site below (the way a browser would ask for it, no scripts run), runs it
// through the page library's tape and sorts it: readable as it arrives, an empty shell until its
// JavaScript runs, or a wall (login, captcha, refusal). The list is a sample to measure with, not a
// list of what's supported: any page goes through the same code.
//
// reads     the text is there without running anything
// partial   some of it is
// needs-js  an empty shell or a challenge page until scripts run
// login     sent to a sign-in page
// refused   4xx or no answer: bot protection that wants a browser's network fingerprint, not more JavaScript
//
//   node scripts/native.mjs page        builds .native/page/rout_page.dll first
//   node tests/sites.mjs                fetches into .native/sites/ (kept for a day) and reports
//   node tests/sites.mjs --offline      reports on what's already there
//   node tests/sites.mjs --only dev     one group
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import koffi from 'koffi';

const SITES = {
  everyday: [
    'https://www.google.com/', 'https://www.google.com/search?q=web+browser+engine', 'https://www.youtube.com/',
    'https://www.youtube.com/watch?v=aqz-KE-bpKQ', 'https://en.wikipedia.org/wiki/Web_browser', 'https://www.reddit.com/r/programming/',
    'https://x.com/', 'https://www.instagram.com/', 'https://web.whatsapp.com/', 'https://mail.google.com/', 'https://www.amazon.in/',
    'https://www.flipkart.com/', 'https://www.google.com/maps', 'https://docs.google.com/', 'https://www.linkedin.com/', 'https://discord.com/app',
  ],
  students: [
    'https://www.khanacademy.org/', 'https://www.coursera.org/', 'https://quizlet.com/', 'https://www.geeksforgeeks.org/dsa/dsa-tutorial-learn-data-structures-and-algorithms/',
    'https://www.w3schools.com/js/', 'https://www.desmos.com/calculator', 'https://www.overleaf.com/', 'https://nptel.ac.in/', 'https://www.notion.so/',
    'https://scholar.google.com/', 'https://arxiv.org/abs/1706.03762', 'https://www.wolframalpha.com/', 'https://www.duolingo.com/',
  ],
  dev: [
    'https://github.com/arjun7n9s/Rout', 'https://stackoverflow.com/questions/11227809/why-is-processing-a-sorted-array-faster-than-processing-an-unsorted-array',
    'https://developer.mozilla.org/en-US/docs/Web/HTML', 'https://www.npmjs.com/package/koffi', 'https://pypi.org/project/requests/',
    'https://docs.python.org/3/library/asyncio.html', 'https://doc.rust-lang.org/book/', 'https://react.dev/', 'https://news.ycombinator.com/',
    'https://dev.to/', 'https://medium.com/', 'https://leetcode.com/problemset/', 'https://codeforces.com/', 'https://www.kaggle.com/',
    'https://huggingface.co/', 'https://vercel.com/', 'https://learn.microsoft.com/en-us/windows/win32/', 'https://code.visualstudio.com/docs',
  ],
  security: [
    'https://www.hackerone.com/', 'https://www.exploit-db.com/', 'https://nvd.nist.gov/vuln/detail/CVE-2021-44228', 'https://owasp.org/www-project-top-ten/',
    'https://tryhackme.com/', 'https://www.hackthebox.com/', 'https://portswigger.net/web-security', 'https://ctftime.org/',
    'https://gtfobins.github.io/', 'https://book.hacktricks.wiki/', 'https://www.shodan.io/', 'https://crt.sh/',
  ],
  ai: ['https://chatgpt.com/', 'https://gemini.google.com/', 'https://claude.ai/', 'https://www.perplexity.ai/', 'https://aimlapi.com/'],
  watch: [
    'https://www.twitch.tv/', 'https://www.jiohotstar.com/', 'https://www.zee5.com/', 'https://www.sonyliv.com/', 'https://www.netflix.com/in/',
    'https://www.primevideo.com/', 'https://open.spotify.com/', 'https://music.youtube.com/',
  ],
  news: ['https://www.bbc.com/news', 'https://www.theverge.com/', 'https://techcrunch.com/', 'https://www.ndtv.com/', 'https://timesofindia.indiatimes.com/'],
};

const root = path.resolve(import.meta.dirname, '..');
const cache = path.join(root, '.native', 'sites');
const offline = process.argv.includes('--offline');
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;
const DAY = 24 * 60 * 60 * 1000;
const HEADERS = {
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'accept-language': 'en-IN,en;q=0.9',
};

// The page library's tape, when it has been built.
const libraryFolder = path.join(root, '.native', 'page');
let scan = null;
if (existsSync(path.join(libraryFolder, 'rout_page.dll'))) {
  koffi.load(path.join(libraryFolder, 'vcruntime140.dll'));
  const library = koffi.load(path.join(libraryFolder, 'rout_page.dll'));
  scan = library.func('int64_t rout_page_v1(const uint8_t *html, size_t bytes, _Out_ uint32_t *rows, size_t words)');
}

function fileFor(url) {
  return path.join(cache, url.replace(/^https:\/\//, '').replace(/[^a-z0-9.-]+/gi, '_').slice(0, 120) + '.json');
}

async function fetchPage(url) {
  const file = fileFor(url);
  if (existsSync(file) && (offline || Date.now() - statSync(file).mtimeMs < DAY)) return JSON.parse(readFileSync(file, 'utf8'));
  if (offline) return null;
  const started = Date.now();
  let page;
  try {
    const response = await fetch(url, { headers: HEADERS, redirect: 'follow', signal: AbortSignal.timeout(20000) });
    const html = await response.text();
    page = { url, final: response.url, status: response.status, type: response.headers.get('content-type') ?? '', ms: Date.now() - started, html };
  } catch (error) {
    page = { url, final: url, status: 0, type: '', ms: Date.now() - started, html: '', error: String(error.cause?.code ?? error.message) };
  }
  writeFileSync(file, JSON.stringify(page));
  return page;
}

const count = (html, pattern) => (html.match(pattern) ?? []).length;

/// Words a reader would see with no scripts run: text rows of the tape, outside <noscript>.
function readable(html) {
  if (!scan) return null;
  const source = Buffer.from(html);
  const n = Number(scan(source, source.length, null, 0));
  if (n < 0) return null;
  const rows = new Uint32Array(n * 4);
  scan(source, source.length, rows, rows.length);
  let words = 0;
  let hidden = 0;
  for (let row = 0; row < n; row++) {
    const [kind, , start, end] = rows.subarray(row * 4, row * 4 + 4);
    if (kind !== 3) {
      const tag = source.toString('latin1', start, Math.min(end, start + 12)).toLowerCase();
      if (tag.startsWith('<noscript')) hidden++;
      else if (tag.startsWith('</noscript') && hidden) hidden--;
      continue;
    }
    if (hidden) continue;
    const text = source.toString('utf8', start, end).replace(/&[#\w]+;/g, ' ');
    words += count(text, /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu);
  }
  return { rows: n, words };
}

const FRAMEWORKS = [
  ['Next.js', /__NEXT_DATA__|\/_next\/static/], ['Nuxt', /__NUXT__|\/_nuxt\//], ['React', /data-reactroot|react-dom|__REACT/],
  ['Angular', /ng-version=|ng-app/], ['Vue', /data-v-[0-9a-f]{6,}|__VUE__/], ['Svelte', /svelte-[a-z0-9]{5,}|__sveltekit/],
  ['Astro', /astro-island|data-astro/], ['Polymer/Lit', /<(ytd|ytmusic|yt)-[a-z-]+/], ['Wiz (Google)', /jscontroller=|jsaction=/],
];

function measure(page) {
  const html = page.html ?? '';
  const read = readable(html);
  const scripts = count(html, /<script\b/gi);
  const external = count(html, /<script\b[^>]*\bsrc=/gi);
  const inlineBytes = [...html.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].reduce((sum, m) => sum + m[1].length, 0);
  const sheets = count(html, /<link\b[^>]*rel=["']?stylesheet/gi);
  const styleBytes = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].reduce((sum, m) => sum + m[1].length, 0);
  const custom = new Set([...html.matchAll(/<([a-z][a-z0-9]*-[a-z0-9-]+)[\s>]/gi)].map((m) => m[1].toLowerCase())).size;
  const frameworks = FRAMEWORKS.filter(([, pattern]) => pattern.test(html)).map(([name]) => name);
  const words = read?.words ?? 0;
  // Refused outright: these want a browser's network fingerprint or cookies, not more JavaScript.
  const refused = page.status === 0 || page.status >= 400;
  // A challenge page instead of the site. Real pages mention captchas too, so only short ones count.
  const challenge = words < 250 && /captcha|are you a robot|unusual traffic|cf-chl|challenge-platform|just a moment|enable javascript and cookies/i.test(html.slice(0, 200000));
  const login = /\/(login|signin|sign_in|accounts)\b|ServiceLogin|log in to continue/i.test(page.final) && page.final !== page.url;
  const kind = refused ? 'refused' : login ? 'login' : words >= 250 ? 'reads' : challenge || (words < 60 && scripts > 2) ? 'needs-js' : 'partial';
  return {
    group: page.group, url: page.url, final: page.final, status: page.status, error: page.error, kb: Math.round(html.length / 1024),
    words, rows: read?.rows ?? null, scripts, external, inlineKb: Math.round(inlineBytes / 1024), sheets, styleKb: Math.round(styleBytes / 1024),
    custom, frameworks, video: /<video\b|player|hls|dash|\.m3u8|\.mpd/i.test(html), kind,
  };
}

mkdirSync(cache, { recursive: true });
const wanted = Object.entries(SITES).filter(([group]) => !only || group === only).flatMap(([group, urls]) => urls.map((url) => ({ group, url })));
const pages = [];
for (let i = 0; i < wanted.length; i += 8) {
  const batch = await Promise.all(wanted.slice(i, i + 8).map(async ({ group, url }) => ({ ...(await fetchPage(url)), group, url })));
  pages.push(...batch.filter((page) => page.status !== undefined));
}

const results = pages.map(measure);
writeFileSync(path.join(cache, 'report.json'), JSON.stringify(results, null, 2));

const pad = (value, width) => String(value).slice(0, width).padEnd(width);
console.log(`${pad('site', 44)} ${pad('kind', 8)} ${pad('http', 5)} ${pad('KB', 6)} ${pad('words', 7)} ${pad('scripts', 8)} ${pad('css', 4)} ${pad('tags-', 6)} frameworks`);
for (const r of results) {
  const name = r.url.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '');
  console.log(`${pad(name, 44)} ${pad(r.kind, 8)} ${pad(r.status || r.error, 5)} ${pad(r.kb, 6)} ${pad(r.words, 7)} ${pad(`${r.scripts}/${r.inlineKb}k`, 8)} ${pad(r.sheets, 4)} ${pad(r.custom, 6)} ${r.frameworks.join(', ')}`);
}
const tally = (list) => Object.fromEntries(['reads', 'partial', 'needs-js', 'login', 'refused'].map((kind) => [kind, list.filter((r) => r.kind === kind).length]));
console.log('\nby group:');
for (const group of Object.keys(SITES)) {
  const list = results.filter((r) => r.group === group);
  if (list.length) console.log(`  ${pad(group, 9)} ${JSON.stringify(tally(list))}`);
}
console.log(`  ${pad('all', 9)} ${JSON.stringify(tally(results))}  of ${results.length}`);
if (!scan) console.log('\n(word counts need the page library: node scripts/native.mjs page)');
