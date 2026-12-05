// Album artwork from Apple's public iTunes Search API, falling back to
// MusicBrainz + Cover Art Archive for albums Apple's store doesn't carry.
// Only artist / album names are sent (never your file). Results are cached in
// localStorage so repeat visits make no requests. Apple limits search to roughly
// 20 calls/minute, so we batch by artist (one call returns most of their albums)
// and run a slow, polite queue; MusicBrainz asks for ≤1 request/second.

const STORE = "unwrapped-art-v4";
const API = "https://itunes.apple.com/search";

let enabled = true;
let cache = {};
try { cache = JSON.parse(localStorage.getItem(STORE) || "{}"); } catch { cache = {}; }

let saveTimer;
const persist = () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(STORE, JSON.stringify(cache)); } catch { /* quota */ }
  }, 400);
};

export const setArtworkEnabled = (v) => { enabled = v; };
export const clearArtworkCache = () => { cache = {}; localStorage.removeItem(STORE); };

const norm = (s = "") =>
  s
    .toLowerCase()
    .normalize("NFKC")
    .replace(/\s*[([].*?[)\]]\s*/g, " ")
    .replace(/\s+-\s+(single|ep)$/i, "")
    .replace(/[‐‑–—]/g, "-")
    .replace(/[^\p{L}\p{N}]+/gu, "")
    .trim();

// ── polite request queue ──────────────────────────────────────────────────
const queue = [];
let running = false;
let pausedUntil = 0;
// Token bucket: a quick burst for the first slides, then ~20/min.
const BURST = 18, REFILL_MS = 3000, GAP = 250;
let tokens = BURST, lastRefill = Date.now();

function request(params) {
  return new Promise((resolve) => {
    queue.push({ params, resolve });
    pump();
  });
}

async function pump() {
  if (running) return;
  running = true;
  while (queue.length) {
    const now = Date.now();
    tokens = Math.min(BURST, tokens + (now - lastRefill) / REFILL_MS);
    lastRefill = now;
    const wait = Math.max(pausedUntil - now, tokens < 1 ? (1 - tokens) * REFILL_MS : 0);
    if (wait) { await new Promise((r) => setTimeout(r, wait)); continue; }
    tokens -= 1;
    const job = queue.shift();
    const url = `${API}?${new URLSearchParams({ media: "music", entity: "album", ...job.params })}`;
    try {
      const res = await fetch(url);
      if (res.status === 403 || res.status === 429) {
        pausedUntil = Date.now() + 20000; // back off, retry once later
        if (!job.retried) { job.retried = true; queue.push(job); } else job.resolve([]);
        continue;
      }
      const data = await res.json();
      job.resolve(data.results ?? []);
    } catch {
      job.resolve([]);
    }
    await new Promise((r) => setTimeout(r, GAP));
  }
  running = false;
}

// ── MusicBrainz fallback (1 req/s) ─────────────────────────────────────────
let mbChain = Promise.resolve();
const mbQuote = (s) => `"${s.replace(/["\\]/g, " ")}"`;
function musicBrainz(artist, album) {
  const run = async () => {
    const q = artist ? `releasegroup:${mbQuote(album)} AND artist:${mbQuote(artist)}` : `releasegroup:${mbQuote(album)}`;
    const url = `https://musicbrainz.org/ws/2/release-group/?${new URLSearchParams({ query: q, fmt: "json", limit: "5" })}`;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(url, { headers: { Accept: "application/json" } });
        if (res.status === 503) { await new Promise((r) => setTimeout(r, 3000)); continue; }
        const data = await res.json();
        const rg = (data["release-groups"] ?? []).find((g) => g.score >= 90 && norm(g.title) === norm(album)) ?? (data["release-groups"] ?? []).find((g) => g.score === 100);
        return rg ? `https://coverartarchive.org/release-group/${rg.id}/front-500` : null;
      } catch { return null; }
    }
    return null;
  };
  const p = mbChain.then(run);
  mbChain = p.then(() => new Promise((r) => setTimeout(r, 1500)));
  return p;
}

const artistResults = new Map();
const byArtist = (artist) => {
  const k = norm(artist);
  if (!artistResults.has(k)) {
    artistResults.set(k, request({ term: artist, attribute: "artistTerm", limit: "200" }));
  }
  return artistResults.get(k);
};

const sameArtist = (x, y) => { const a = norm(x), b = norm(y); return a && b && (a === b || a.includes(b) || b.includes(a)); };
const NOISE = /karaoke|カラオケ|tribute|instrumental|lullaby|cover/i;

const best = (results, album, artist) => {
  const a = norm(album);
  const ar = artist ? norm(artist) : null;
  const scored = results
    // When we know the artist, only accept that artist's releases (search also returns karaoke/tribute albums).
    .filter((r) => !artist || sameArtist(r.artistName, artist))
    .filter((r) => NOISE.test(album) || !NOISE.test(`${r.collectionName} ${r.artistName}`))
    .map((r) => {
      const c = norm(r.collectionName);
      let s = 0;
      // Exact title (editions are already stripped by norm), or a longer store title that
      // begins with ours ("Metallica: Remastered"). Never the reverse: "Album 2" must not
      // borrow "Album"'s cover, which is how one cover ended up on several albums.
      if (c === a) s = 3;
      else if (a.length >= 4 && c.startsWith(a)) s = 2;
      if (s && ar && norm(r.artistName).includes(ar)) s += 0.5;
      return { r, s };
    })
    .filter((x) => x.s > 0)
    .sort((x, y) => y.s - x.s);
  return scored[0]?.r ?? null;
};

const big = (url, px = 600) => url?.replace(/\/\d+x\d+bb\.(jpg|png)$/, `/${px}x${px}bb.$1`) ?? null;

const inflight = new Map();

/** Resolve a 600px artwork URL (or null) for an album. */
export function getArtwork(artist, album) {
  if (!enabled || !album) return Promise.resolve(null);
  const key = `${norm(artist)}|${norm(album)}`;
  if (key in cache) return Promise.resolve(cache[key] || null);
  if (inflight.has(key)) return inflight.get(key);
  const p = (async () => {
    const various = !artist || /various/i.test(artist);
    let hit = various ? null : best(await byArtist(artist), album, artist);
    let url = hit ? big(hit.artworkUrl100) : null;
    if (!url) url = await musicBrainz(various ? null : artist, album);
    if (!url) {
      const res = await request({ term: various ? album : `${artist} ${album}`, limit: "10" });
      hit = best(res, album, various ? null : artist);
      url = hit ? big(hit.artworkUrl100) : "";
    }
    cache[key] = url;
    persist();
    inflight.delete(key);
    return url || null;
  })();
  inflight.set(key, p);
  return p;
}

/** Cached artwork URL without fetching: string ("" = known miss) or undefined if not looked up yet. */
export function peekArtwork(artist, album) {
  return cache[`${norm(artist)}|${norm(album)}`];
}

// ── Artist photos via Wikidata (image P18, hosted on Wikimedia Commons) ────
let wdChain = Promise.resolve();
function wikidata(params) {
  const run = async () => {
    try {
      const res = await fetch(`https://www.wikidata.org/w/api.php?${new URLSearchParams({ ...params, format: "json", origin: "*" })}`);
      if (!res.ok) return null; // 429 etc: treat as "try again another time"
      return await res.json();
    } catch { return null; }
  };
  const p = wdChain.then(run);
  wdChain = p.then(() => new Promise((r) => setTimeout(r, 700)));
  return p;
}

/** Resolve a photo URL (or null) for an artist. */
export function getArtistImage(name) {
  if (!enabled || !name) return Promise.resolve(null);
  const key = `artist:${norm(name)}`;
  if (key in cache) return Promise.resolve(cache[key] || null);
  if (inflight.has(key)) return inflight.get(key);
  const p = (async () => {
    const term = name.replace(/[‐‑–—]/g, "-").replace(/"/g, " ");
    // Full-text search limited to items with an image and a record label, i.e. musicians/bands.
    const found = await wikidata({ action: "query", list: "search", srsearch: `"${term}" haswbstatement:P18 haswbstatement:P264`, srlimit: "1" });
    inflight.delete(key);
    if (!found) return null; // rate limited: don't cache the miss
    const id = found.query?.search?.[0]?.title;
    let url = "";
    if (id) {
      const ent = await wikidata({ action: "wbgetentities", ids: id, props: "claims" });
      if (!ent) return null;
      const file = ent.entities?.[id]?.claims?.P18?.[0]?.mainsnak?.datavalue?.value;
      if (file) url = `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=640`;
    }
    cache[key] = url;
    persist();
    return url || null;
  })();
  inflight.set(key, p);
  return p;
}

/** Warm the cache in priority order (fire & forget). */
export function prefetch(list, onProgress) {
  const ps = list.map(({ artist, album, photo }) => (photo ? getArtistImage(artist) : getArtwork(artist, album)));
  let done = 0;
  ps.forEach((p) => p.then(() => onProgress?.(++done, ps.length)));
  return Promise.all(ps);
}

// ── Cover element with generated placeholder ──────────────────────────────
const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619); return h >>> 0; };

export function coverEl(artist, album, { className = "", label: showLabel = true } = {}) {
  const el = document.createElement("div");
  el.className = `cover ${className}`;
  const h = hash(`${artist}|${album}`);
  const h1 = h % 360, h2 = (h1 + 30 + ((h >>> 9) % 60)) % 360;
  el.style.background = `linear-gradient(${(h >>> 3) % 360}deg, hsl(${h1} 32% 46%), hsl(${h2} 28% 22%))`;
  if (showLabel) {
    const label = document.createElement("span");
    label.className = "cover-label";
    label.textContent = album;
    el.appendChild(label);
  }
  attachImage(el, getArtwork(artist, album));
  return el;
}

function attachImage(el, urlPromise) {
  return urlPromise.then((url) => {
    if (!url) return false;
    const img = new Image();
    img.alt = "";
    img.decoding = "async";
    img.draggable = false;
    img.onload = () => { el.appendChild(img); el.classList.add("has-art"); };
    img.src = url;
    return true;
  });
}

/** Artist photo, falling back to one of their album covers when no photo is found. */
export function artistEl(name, fallbackAlbum, { className = "" } = {}) {
  const el = coverEl(name, fallbackAlbum || name, { className: `artist-photo ${className}`, label: false });
  // coverEl already started the album lookup; swap in the photo if there is one.
  getArtistImage(name).then((url) => {
    if (!url) return;
    const photo = new Image();
    photo.alt = "";
    photo.decoding = "async";
    photo.draggable = false;
    photo.className = "photo";
    photo.onload = () => { el.appendChild(photo); el.classList.add("has-art", "has-photo"); };
    photo.src = url;
  });
  return el;
}
