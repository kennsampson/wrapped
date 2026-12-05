// Runs off the main thread: turns an Apple Music / iTunes Library.xml (a plist)
// into plain JSON. Nothing here touches the network — the file never leaves the browser.

const ENTITY = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s) =>
  s.indexOf("&") === -1
    ? s
    : s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
        if (e[0] === "#") {
          const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
          return Number.isFinite(code) ? String.fromCodePoint(code) : m;
        }
        return ENTITY[e] ?? m;
      });

/** Minimal, fast plist parser (tokenizes tags with a single regex pass). */
export function parsePlist(xml) {
  const re = /<(\/?)([a-zA-Z]+)(\s*\/)?>|<\?[^>]*\?>|<!(?:DOCTYPE|--)[^>]*>/g;
  const stack = []; // frames: { type: 'dict'|'array', value, key }
  let root;
  let textStart = 0;

  const push = (val) => {
    const top = stack[stack.length - 1];
    if (!top) return void (root = val);
    if (top.type === "array") top.value.push(val);
    else {
      top.value[top.key] = val;
      top.key = null;
    }
  };

  let m;
  while ((m = re.exec(xml))) {
    const [, close, tag, selfClose] = m;
    if (!tag) continue; // prolog / doctype / comment
    if (selfClose) {
      if (tag === "true") push(true);
      else if (tag === "false") push(false);
      else if (tag === "dict") push({});
      else if (tag === "array") push([]);
      else if (tag === "string") push("");
    } else if (!close) {
      if (tag === "dict" || tag === "array") stack.push({ type: tag, value: tag === "dict" ? {} : [], key: null });
      textStart = re.lastIndex;
    } else {
      if (tag === "dict" || tag === "array") {
        push(stack.pop().value);
      } else {
        const raw = xml.slice(textStart, m.index);
        switch (tag) {
          case "key": stack[stack.length - 1].key = decode(raw); break;
          case "string": push(decode(raw)); break;
          case "integer": push(Number(raw)); break;
          case "real": push(parseFloat(raw)); break;
          case "date": push(raw); break; // keep ISO string
          case "data": push(raw.replace(/\s+/g, "")); break;
          default: break; // plist wrapper
        }
      }
    }
  }
  return root;
}

const pick = (t) => ({
  id: t["Track ID"],
  pid: t["Persistent ID"],
  name: t["Name"] ?? "Untitled",
  artist: t["Artist"] ?? "Unknown Artist",
  albumArtist: t["Album Artist"] ?? null,
  album: t["Album"] ?? "Unknown Album",
  composer: t["Composer"] ?? null,
  genre: t["Genre"] ?? null,
  grouping: t["Grouping"] ?? null,
  kind: t["Kind"] ?? null,
  durationMs: t["Total Time"] ?? 0,
  sizeBytes: t["Size"] ?? 0,
  year: t["Year"] ?? null,
  releaseDate: t["Release Date"] ?? null,
  dateAdded: t["Date Added"] ?? null,
  dateModified: t["Date Modified"] ?? null,
  playCount: t["Play Count"] ?? 0,
  playDate: t["Play Date UTC"] ?? null,
  skipCount: t["Skip Count"] ?? 0,
  skipDate: t["Skip Date"] ?? null,
  loved: !!(t["Loved"] || t["Favorited"]),
  disliked: !!t["Disliked"],
  compilation: !!t["Compilation"],
  rating: t["Rating"] ?? null,
  bitRate: t["Bit Rate"] ?? null,
  trackNumber: t["Track Number"] ?? null,
  discNumber: t["Disc Number"] ?? null,
  trackType: t["Track Type"] ?? null,
  podcast: !!t["Podcast"],
  video: !!(t["Has Video"] || t["Movie"] || t["Music Video"] || t["TV Show"]),
});

self.onmessage = async (e) => {
  try {
    const file = e.data;
    self.postMessage({ type: "progress", stage: "reading" });
    const text = typeof file === "string" ? file : await file.text();
    self.postMessage({ type: "progress", stage: "parsing" });
    const plist = parsePlist(text);
    if (!plist || typeof plist !== "object" || !plist.Tracks) {
      throw new Error("This doesn't look like an Apple Music library export (no Tracks found).");
    }
    const tracks = Object.values(plist.Tracks)
      .map(pick)
      .filter((t) => !t.podcast && !t.video);
    const playlists = (plist.Playlists ?? [])
      .filter((p) => !p.Master && !p["Distinguished Kind"])
      .map((p) => ({
        name: p.Name,
        id: p["Playlist ID"],
        smart: !!p["Smart Info"],
        trackIds: (p["Playlist Items"] ?? []).map((i) => i["Track ID"]),
      }));
    const json = {
      library: {
        exportedAt: plist.Date ?? null,
        applicationVersion: plist["Application Version"] ?? null,
        trackCount: tracks.length,
        playlistCount: playlists.length,
      },
      tracks,
      playlists,
    };
    self.postMessage({ type: "done", json });
  } catch (err) {
    self.postMessage({ type: "error", message: err.message || String(err) });
  }
};
