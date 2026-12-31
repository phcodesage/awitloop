import type { Song } from "../shared/protocol";

// Keyless YouTube search, with fallbacks (see searchSongs).
// Results are cached at the edge so a busy room doesn't hammer YouTube.

const INNERTUBE_URL = "https://www.youtube.com/youtubei/v1/search?prettyPrint=false";
const CLIENT = { clientName: "WEB", clientVersion: "2.20261215.01.00", hl: "en", gl: "PH" };
/** InnerTube "Type: Video" filter; drops channels, playlists and shorts shelves. */
const VIDEOS_ONLY = "EgIQAQ%3D%3D";
const KARAOKE_WORDS = /karaoke|videoke|instrumental|minus one|sing ?along|backing track/i;
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
/** Skips YouTube's cookie-consent interstitial, which Workers in EU locations otherwise get. */
const CONSENT_COOKIE = "SOCS=CAI; CONSENT=YES+cb";

export class SearchUnavailableError extends Error {}

/**
 * Searches YouTube, trying each source in turn until one answers:
 *  1. InnerTube (the API youtube.com itself uses, no key needed),
 *  2. the youtube.com results page, read from its embedded data,
 *  3. the official YouTube Data API, only when a YOUTUBE_API_KEY secret is set.
 * YouTube sometimes refuses requests from Cloudflare's addresses with a 403, which
 * used to break search completely; now one refusal just moves on to the next source.
 */
export async function searchSongs(query: string, karaokeOnly: boolean, ctx: ExecutionContext, apiKey?: string): Promise<Song[]> {
  const q = query.trim().slice(0, 120);
  if (!q) return [];
  const full = karaokeOnly && !KARAOKE_WORDS.test(q) ? `${q} karaoke` : q;

  const cache = caches.default;
  const key = new Request(`https://cache.awitloop/search/v3?q=${encodeURIComponent(full.toLowerCase())}`);
  const hit = await cache.match(key);
  if (hit) return hit.json();

  const failures: string[] = [];
  let found: Song[] | null = null;
  let embedChecked = false;

  for (const [name, source] of [
    ["innertube", searchInnertube],
    ["results page", searchResultsPage],
  ] as const) {
    try {
      const songs = await source(full);
      found = songs;
      if (songs.length) break;
    } catch (err) {
      failures.push(`${name}: ${err instanceof Error ? err.message : err}`);
    }
  }

  if (!found?.length && apiKey) {
    try {
      found = await searchDataApi(full, apiKey);
      embedChecked = true;
    } catch (err) {
      failures.push(`data api: ${err instanceof Error ? err.message : err}`);
    }
  }

  if (found === null) {
    console.error("search failed", failures);
    throw new SearchUnavailableError("Song search is unavailable right now.");
  }

  let songs = found;
  if (!embedChecked) {
    const flags = await Promise.all(found.map((s) => embeddable(s.videoId, ctx)));
    songs = found.filter((_, i) => flags[i]);
  }
  songs = songs.slice(0, 24);

  // Empty answers are cached briefly only, so a hiccup doesn't stick for hours.
  const ttl = songs.length ? 21600 : 120;
  const out = Response.json(songs, { headers: { "cache-control": `public, max-age=${ttl}` } });
  ctx.waitUntil(cache.put(key, out.clone()));
  return songs;
}

async function searchInnertube(query: string): Promise<Song[]> {
  const res = await fetch(INNERTUBE_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "user-agent": UA,
      "accept-language": "en-US,en;q=0.9",
      origin: "https://www.youtube.com",
      referer: `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
      "x-youtube-client-name": "1",
      "x-youtube-client-version": CLIENT.clientVersion,
      cookie: CONSENT_COOKIE,
    },
    body: JSON.stringify({ context: { client: CLIENT }, query, params: VIDEOS_ONLY }),
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return parse(await res.json());
}

async function searchResultsPage(query: string): Promise<Song[]> {
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&sp=${VIDEOS_ONLY}&hl=en&gl=PH`;
  const res = await fetch(url, {
    headers: { "user-agent": UA, "accept-language": "en-US,en;q=0.9", accept: "text/html", cookie: CONSENT_COOKIE },
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const html = await res.text();
  const m = html.match(/ytInitialData\s*=\s*(\{.+?\});\s*<\/script>/s);
  if (!m) throw new Error("no ytInitialData");
  return parse(JSON.parse(m[1]));
}

/** Official API. Costs quota (about 100 searches a day on the free tier), so it's the last resort. */
async function searchDataApi(query: string, apiKey: string): Promise<Song[]> {
  const base = "https://www.googleapis.com/youtube/v3";
  const sp = new URLSearchParams({
    part: "snippet",
    type: "video",
    videoEmbeddable: "true",
    maxResults: "25",
    regionCode: "PH",
    q: query,
    key: apiKey,
  });
  const res = await fetch(`${base}/search?${sp}`, { signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as { items?: any[] };
  const items = (data.items ?? []).filter((i) => i?.id?.videoId && i?.snippet?.liveBroadcastContent === "none");
  if (!items.length) return [];

  const ids = items.map((i) => i.id.videoId as string);
  const vp = new URLSearchParams({ part: "contentDetails,status", id: ids.join(","), key: apiKey });
  const vres = await fetch(`${base}/videos?${vp}`, { signal: AbortSignal.timeout(6000) });
  const details = new Map<string, { duration: number; embeddable: boolean }>();
  if (vres.ok) {
    const vdata = (await vres.json()) as { items?: any[] };
    for (const v of vdata.items ?? []) {
      details.set(v.id, { duration: isoSeconds(v.contentDetails?.duration ?? ""), embeddable: v.status?.embeddable !== false });
    }
  }

  return items
    .filter((i) => details.get(i.id.videoId)?.embeddable !== false)
    .map((i) => ({
      videoId: i.id.videoId,
      title: decodeEntities(i.snippet.title ?? ""),
      channel: decodeEntities(i.snippet.channelTitle ?? ""),
      duration: details.get(i.id.videoId)?.duration ?? 0,
      thumb: `https://i.ytimg.com/vi/${i.id.videoId}/mqdefault.jpg`,
    }));
}

function isoSeconds(iso: string): number {
  const m = iso.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return 0;
  const [, d, h, min, s] = m.map((x) => Number(x) || 0);
  return ((d * 24 + h) * 60 + min) * 60 + s;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

/**
 * Many big karaoke channels (Sing King among them) disable embedding, which is
 * the classic "song won't play on the TV" bug. oEmbed answers 401 for those, so
 * we drop them before anyone can queue them. Unknown answers are kept.
 */
async function embeddable(videoId: string, ctx: ExecutionContext): Promise<boolean> {
  const cache = caches.default;
  const key = new Request(`https://cache.awitloop/embed/${videoId}`);
  const hit = await cache.match(key);
  if (hit) return (await hit.text()) === "1";
  let ok = true;
  try {
    const res = await fetch(`https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=${videoId}`, {
      signal: AbortSignal.timeout(2500),
    });
    if (res.status === 401 || res.status === 403 || res.status === 404) ok = false;
    else if (!res.ok) return true; // don't cache transient failures
  } catch {
    return true;
  }
  ctx.waitUntil(cache.put(key, new Response(ok ? "1" : "0", { headers: { "cache-control": "public, max-age=604800" } })));
  return ok;
}

export async function suggest(query: string): Promise<string[]> {
  const q = query.trim().slice(0, 80);
  if (!q) return [];
  const url = `https://suggestqueries-clients6.youtube.com/complete/search?client=firefox&ds=yt&hl=en&q=${encodeURIComponent(q)}`;
  let res: Response;
  try {
    res = await fetch(url, { cf: { cacheTtl: 3600, cacheEverything: true }, signal: AbortSignal.timeout(3000) });
  } catch {
    return [];
  }
  if (!res.ok) return [];
  try {
    const data = (await res.json()) as [string, string[]];
    return (data[1] ?? []).slice(0, 8);
  } catch {
    return [];
  }
}

function parse(json: any): Song[] {
  const sections =
    json?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents ?? [];
  const songs: Song[] = [];
  const seen = new Set<string>();
  for (const section of sections) {
    for (const item of section?.itemSectionRenderer?.contents ?? []) {
      const v = item?.videoRenderer;
      if (!v?.videoId || seen.has(v.videoId)) continue;
      // Live streams have no length and can't be sung along to.
      const length: string | undefined = v.lengthText?.simpleText;
      if (!length) continue;
      seen.add(v.videoId);
      songs.push({
        videoId: v.videoId,
        title: text(v.title),
        channel: text(v.ownerText),
        duration: toSeconds(length),
        thumb: `https://i.ytimg.com/vi/${v.videoId}/mqdefault.jpg`,
      });
      if (songs.length >= 28) return songs; // + fallbacks and oEmbed checks stays under the 50-subrequest cap
    }
  }
  return songs;
}

function text(node: any): string {
  if (!node) return "";
  if (typeof node.simpleText === "string") return node.simpleText;
  return (node.runs ?? []).map((r: any) => r.text).join("");
}

function toSeconds(length: string): number {
  return length.split(":").reduce((acc, part) => acc * 60 + (parseInt(part, 10) || 0), 0);
}
