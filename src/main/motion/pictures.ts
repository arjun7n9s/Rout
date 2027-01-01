// Where free pictures and footage come from. Each library is asked in its own way and answers with the same few things: what
// it is, where it is, and who has to be named. Three of them want to know who asks (accounts.ts); the others serve everybody.
import { keyFor, openverseToken } from './accounts';
import { stem } from './props';
import { type Bare, json, plain, query, short } from './web';

// ---- Wikimedia Commons and Wikipedia -----------------------------------------------------------------------------------

interface CommonsInfo {
  url: string;
  thumburl?: string;
  descriptionurl: string;
  width: number;
  height: number;
  size: number;
  mime: string;
  duration?: number;
  extmetadata?: Record<string, { value?: string }>;
}
export interface CommonsPage {
  index?: number;
  title: string;
  imagerepository?: string;
  imageinfo?: CommonsInfo[];
}
interface Wiki {
  error?: { code: string };
  query?: { pages?: Record<string, CommonsPage & { pageimage?: string }> };
}

/** Asks a wiki. It says that it is busy with a friendly face: then it is asked again, a little later. */
async function wiki(where: 'commons.wikimedia' | 'en.wikipedia', values: Record<string, string | number>): Promise<Array<CommonsPage & { pageimage?: string }>> {
  for (const wait of [900, 2500, 0]) {
    const data = await json<Wiki>(`https://${where}.org/w/api.php?${query({ action: 'query', format: 'json', ...values })}`);
    if (!data.error) {
      return Object.values(data.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    }
    if (!wait) {
      throw new Error(/busy/.test(data.error.code) ? 'it is too busy right now' : data.error.code);
    }
    await new Promise((done) => setTimeout(done, wait));
  }
  return [];
}

const INFO = { prop: 'imageinfo', iiprop: 'url|size|extmetadata|mime', iiurlwidth: 480 };

export function commonsCredit(info?: { extmetadata?: Record<string, { value?: string }> }): string {
  const about = info?.extmetadata ?? {};
  return `${short(plain(about.Artist?.value ?? 'Unknown'), 60)}, ${plain(about.LicenseShortName?.value ?? 'see page')}, via Wikimedia Commons`;
}

/** A page of Commons as a find. Drawings and small things are left where they are. */
function fromCommons(page: CommonsPage, type: 'bitmap' | 'video' | 'audio'): Bare[] {
  const info = page.imageinfo?.[0];
  if (!info || (type === 'bitmap' && (!/jpeg|png|webp/.test(info.mime) || info.width < 700))) {
    return [];
  }
  const title = plain(page.title.replace(/^File:/, '').replace(/\.\w+$/, ''));
  const licence = plain(info.extmetadata?.LicenseShortName?.value ?? 'see page');
  // The originals can be a hundred megabytes. Smaller ones come in a few widths only, and 3840 is the largest of them.
  const url = type === 'bitmap' && info.width > 3840 && info.thumburl ? info.thumburl.replace(/\/\d+px-/, '/3840px-') : info.url;
  const [size, pixels] = type === 'audio' ? ['', undefined] : [`${info.width}×${info.height} · `, Math.max(info.width, info.height)];
  return [{ title: short(title), thumb: info.thumburl, url, page: info.descriptionurl, credit: commonsCredit(info), detail: `${size}${licence}`, name: title, ...(pixels ? { pixels } : {}) }];
}

export async function commons(what: string, type: 'bitmap' | 'video' | 'audio', count: number): Promise<Bare[]> {
  const pages = await wiki('commons.wikimedia', { generator: 'search', gsrsearch: `filetype:${type} ${what}`, gsrnamespace: 6, gsrlimit: Math.min(50, count + 4), ...INFO });
  return pages.flatMap((page) => fromCommons(page, type)).slice(0, count);
}

/**
 * What the encyclopedia shows: the first picture of every article that fits, and then all that stands in the best of them.
 * Somebody has chosen each of these to show just that thing, so this is the surest place for anything that has a name.
 */
export async function encyclopedia(what: string, count: number): Promise<Bare[]> {
  const articles = await wiki('en.wikipedia', { generator: 'search', gsrsearch: what, gsrlimit: 10, prop: 'pageimages', piprop: 'name', pilicense: 'free' });
  const firsts = articles.flatMap(({ pageimage }) => (pageimage ? [`File:${pageimage.replace(/_/g, ' ')}`] : []));
  const [leads, inside] = await Promise.all([
    firsts.length ? wiki('commons.wikimedia', { titles: firsts.join('|'), ...INFO }) : [],
    articles[0] ? wiki('en.wikipedia', { titles: articles[0].title, generator: 'images', gimlimit: 40, ...INFO }) : [],
  ]);
  const placed = leads.sort((a, b) => firsts.indexOf(a.title) - firsts.indexOf(b.title));
  // What isn't on Commons is there by permission for that article only.
  return [...placed, ...inside.filter(({ imagerepository }) => imagerepository === 'shared')].flatMap((page) => fromCommons(page, 'bitmap')).slice(0, count);
}

// ---- Openverse ---------------------------------------------------------------------------------------------------------

interface OpenverseItem {
  title?: string;
  url: string;
  thumbnail?: string;
  creator?: string;
  license: string;
  license_version?: string;
  foreign_landing_url: string;
  width?: number;
  height?: number;
  duration?: number;
  source?: string;
}

export async function openverse(what: string, kind: 'images' | 'audio', count: number, category = ''): Promise<Bare[]> {
  const token = await openverseToken();
  const data = await json<{ results: OpenverseItem[] }>(
    `https://api.openverse.org/v1/${kind}/?${query({ q: what, license: 'cc0,pdm,by,by-sa', page_size: Math.min(20, count + 3), mature: 'false', ...(category ? { category } : {}) })}`,
    token ? { headers: { Authorization: `Bearer ${token}` } } : {},
  );
  return data.results.slice(0, count).map((item) => {
    const licence = item.license === 'cc0' ? 'CC0' : item.license === 'pdm' ? 'Public domain' : `CC ${item.license.toUpperCase()} ${item.license_version ?? ''}`.trim();
    const seconds = item.duration ? `${Math.round(item.duration / 100) / 10} s · ` : '';
    return {
      title: short(plain(item.title || what)),
      thumb: item.thumbnail,
      url: item.url,
      page: item.foreign_landing_url,
      credit: `${short(plain(item.creator || 'Unknown'), 60)}, ${licence}${item.source ? `, via ${item.source}` : ''}`,
      detail: `${seconds}${item.width ? `${item.width}×${item.height} · ` : ''}${licence}`,
      name: plain(item.title || what),
      ...(item.width && item.height ? { pixels: Math.max(item.width, item.height) } : {}),
    };
  });
}

// ---- Wellcome, for bodies, medicine and old science --------------------------------------------------------------------

interface WellcomeImage {
  thumbnail: { url: string; license: { id: string; label: string }; credit?: string };
  source: { id: string; title: string; contributors?: Array<{ agent: { label: string } }> };
}

export async function wellcome(what: string, count: number): Promise<Bare[]> {
  const data = await json<{ results: WellcomeImage[] }>(`https://api.wellcomecollection.org/catalogue/v2/images?${query({ query: what, 'locations.license': 'cc-by,cc-0,pdm', pageSize: count, include: 'source.contributors' })}`, { timeout: 8000 });
  return data.results.map(({ thumbnail, source }) => {
    const image = thumbnail.url.replace(/\/info\.json$/, '');
    const licence = { 'cc-by': 'CC BY 4.0', 'cc-0': 'CC0' }[thumbnail.license.id] ?? 'Public domain';
    const maker = source.contributors?.[0]?.agent.label;
    return {
      title: short(plain(source.title)),
      thumb: `${image}/full/480,/0/default.jpg`,
      url: `${image}/full/max/0/default.jpg`,
      page: `https://wellcomecollection.org/works/${source.id}`,
      credit: `${maker ? `${short(plain(maker), 60)}, ` : ''}${licence}, via Wellcome Collection`,
      detail: licence,
      name: plain(source.title).slice(0, 60),
    };
  });
}

// ---- iNaturalist, for everything that lives ----------------------------------------------------------------------------

interface Observation {
  uri: string;
  user?: { login: string; name?: string | null };
  photos: Array<{ url: string; license_code: string | null; original_dimensions?: { width: number; height: number } }>;
}

/** Asks for animals and plants by their kind, and for nothing at all when what is looked for isn't one. */
export async function nature(what: string, count: number): Promise<Bare[]> {
  const last = (words: string): string => stem(words.match(/[\p{L}\p{N}]+/gu)?.at(-1) ?? '');
  const { results: kinds } = await json<{ results: Array<{ id: number; name: string; preferred_common_name?: string }> }>(`https://api.inaturalist.org/v1/taxa?${query({ q: what, per_page: 3 })}`, { timeout: 5000 });
  const kind = kinds.find((one) => last(one.preferred_common_name ?? '') === last(what) || one.name.toLowerCase() === what.trim().toLowerCase());
  if (!kind) {
    return [];
  }
  const { results } = await json<{ results: Observation[] }>(`https://api.inaturalist.org/v1/observations?${query({ taxon_id: kind.id, photo_license: 'cc0,cc-by,cc-by-sa', quality_grade: 'research', order_by: 'votes', per_page: count, photos: 'true' })}`, { timeout: 8000 });
  return results.flatMap(({ uri, user, photos: [photo] }) => {
    if (!photo?.license_code) {
      return [];
    }
    const [name, licence] = [kind.preferred_common_name ?? kind.name, photo.license_code === 'cc0' ? 'CC0' : `${photo.license_code.toUpperCase().replace('CC-', 'CC ')} 4.0`];
    const size = photo.original_dimensions;
    return [{
      title: name,
      thumb: photo.url.replace('/square.', '/medium.'),
      url: photo.url.replace('/square.', '/original.'),
      page: uri,
      credit: `${user?.name || user?.login || 'Unknown'}, ${licence}, via iNaturalist`,
      detail: `${size ? `${size.width}×${size.height} · ` : ''}${licence}`,
      name,
      ...(size ? { pixels: Math.max(size.width, size.height) } : {}),
    }];
  });
}

// ---- NASA --------------------------------------------------------------------------------------------------------------

export interface NasaItem {
  data: Array<{ title: string; nasa_id: string; center?: string; photographer?: string; secondary_creator?: string }>;
  links?: Array<{ href: string; rel: string }>;
  href: string;
}

export async function nasa(what: string, type: 'image' | 'video', count: number): Promise<Bare[]> {
  const data = await json<{ collection: { items: NasaItem[] } }>(`https://images-api.nasa.gov/search?${query({ q: what, media_type: type, page_size: count * 2 })}`);
  // The same picture is often there twice, as KSC00pp1918 and KSC-00PP-1918.
  const plainId = (item: NasaItem): string => item.data[0].nasa_id.toLowerCase().replace(/[^a-z0-9]/g, '');
  const single = data.collection.items.filter((item, i, all) => all.findIndex((other) => plainId(other) === plainId(item)) === i);
  return single.slice(0, count).map((item) => {
    const about = item.data[0];
    const maker = about.photographer || about.secondary_creator || `NASA${about.center ? `/${about.center}` : ''}`;
    return {
      title: short(plain(about.title)),
      thumb: item.links?.find((link) => link.rel === 'preview')?.href.replace(/^http:/, 'https:'),
      url: `nasa:${item.href.replace(/^http:/, 'https:')}`,
      page: `https://images.nasa.gov/details/${encodeURIComponent(about.nasa_id)}`,
      credit: `${short(maker, 60)}, NASA`,
      detail: 'NASA · usually public domain, check the page',
      name: plain(about.title),
    };
  });
}

// ---- Pixabay and Pexels, for what the world looks like today -------------------------------------------------------------

interface PixabayHit {
  pageURL: string;
  tags: string;
  user: string;
  webformatURL?: string;
  largeImageURL?: string;
  fullHDURL?: string;
  imageURL?: string;
  imageWidth?: number;
  imageHeight?: number;
  duration?: number;
  videos?: Record<'large' | 'medium' | 'small' | 'tiny', { url: string; width: number; height: number; thumbnail?: string }>;
}

export async function pixabay(what: string, kind: 'photo' | 'video', count: number, tall: boolean): Promise<Bare[]> {
  const key = keyFor('pixabay');
  if (!key) {
    return [];
  }
  const ask = { key, q: what.slice(0, 100), per_page: Math.max(3, Math.min(50, count)), safesearch: 'true' };
  const { hits } = await json<{ hits: PixabayHit[] }>(`https://pixabay.com/api/${kind === 'video' ? `videos/?${query(ask)}` : `?${query({ ...ask, image_type: 'photo', orientation: tall ? 'vertical' : 'horizontal', min_width: 1200 })}`}`);
  return hits.flatMap((hit): Bare[] => {
    const shared = { title: short(hit.tags), page: hit.pageURL, credit: `${hit.user}, via Pixabay`, name: hit.tags.split(',').slice(0, 2).map((tag) => tag.trim()).join(' ') };
    if (kind === 'photo') {
      const [width, height] = [hit.imageWidth ?? 0, hit.imageHeight ?? 0];
      const url = hit.fullHDURL ?? hit.largeImageURL ?? hit.webformatURL;
      return url ? [{ ...shared, thumb: hit.webformatURL, url, detail: `${width}×${height} · Pixabay licence`, pixels: Math.max(width, height) }] : [];
    }
    // The largest there is, up to 4K: a film can go closer into it.
    const best = (['large', 'medium', 'small', 'tiny'] as const).map((size) => hit.videos?.[size]).find((one) => one?.url);
    return best ? [{ ...shared, thumb: best.thumbnail, url: best.url, detail: `${hit.duration ?? '?'} s · ${best.width}×${best.height} · Pixabay licence`, pixels: Math.max(best.width, best.height) }] : [];
  });
}

interface PexelsPhoto {
  url: string;
  width: number;
  height: number;
  photographer: string;
  alt?: string;
  src: Record<'original' | 'large2x' | 'large' | 'medium', string>;
}
interface PexelsVideo {
  url: string;
  width: number;
  height: number;
  image: string;
  duration: number;
  user: { name: string };
  video_files: Array<{ link: string; width: number | null; height: number | null; file_type: string }>;
}

export async function pexels(what: string, kind: 'photo' | 'video', count: number, tall: boolean): Promise<Bare[]> {
  const key = keyFor('pexels');
  if (!key) {
    return [];
  }
  const values = query({ query: what, per_page: Math.min(40, count), orientation: tall ? 'portrait' : 'landscape' });
  const data = await json<{ photos?: PexelsPhoto[]; videos?: PexelsVideo[] }>(`https://api.pexels.com/${kind === 'video' ? 'videos' : 'v1'}/search?${values}`, { headers: { Authorization: key } });
  const called = (url: string): string => url.split('/').filter(Boolean).pop()?.replace(/-?\d+$/, '').replace(/-/g, ' ') || what;
  const photos = (data.photos ?? []).map((photo) => ({
    title: short(photo.alt || called(photo.url)),
    thumb: photo.src.medium,
    url: photo.src.large2x ?? photo.src.original,
    page: photo.url,
    credit: `${photo.photographer}, via Pexels`,
    detail: `${photo.width}×${photo.height} · Pexels licence`,
    name: called(photo.url).slice(0, 48),
    pixels: Math.max(photo.width, photo.height),
  }));
  const videos = (data.videos ?? []).flatMap((video) => {
    const files = video.video_files.filter((file) => file.file_type === 'video/mp4' && Math.max(file.width ?? 0, file.height ?? 0) <= 3840).sort((a, b) => (b.width ?? 0) - (a.width ?? 0));
    return files[0] ? [{ title: short(called(video.url)), thumb: video.image, url: files[0].link, page: video.url, credit: `${video.user.name}, via Pexels`, detail: `${video.duration} s · ${files[0].width}×${files[0].height} · Pexels licence`, name: called(video.url).slice(0, 48), pixels: Math.max(files[0].width ?? 0, files[0].height ?? 0) }] : [];
  });
  return [...photos, ...videos];
}
