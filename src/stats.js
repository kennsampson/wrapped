// Turns parsed library JSON into "Wrapped" stats for a given year.
//
// Note on Apple's export: it only stores a lifetime Play Count / Skip Count and the
// *last* play / skip date per track. There is no per-play history. So "this year"
// means tracks whose last play (or skip) happened in that year, and counts are the
// lifetime counts of those tracks — the closest honest approximation the file allows.

const yearOf = (iso) => (iso ? Number(iso.slice(0, 4)) : null);
const sum = (arr, f) => arr.reduce((a, x) => a + f(x), 0);

export const artistOf = (t) =>
  (t.compilation ? t.artist : t.albumArtist || t.artist).replace(/\s+(feat\.?|ft\.?|featuring)\s.*$/i, "").trim();

/** Artist/album pair for artwork lookups. */
export const artRef = (t) => ({ artist: t.compilation ? "Various Artists" : artistOf(t), album: t.album });

export const albumKey = (t) => `${(t.compilation ? "various" : artistOf(t)).toLowerCase()}|${t.album.toLowerCase()}`;

const genreKey = (g) => g.toLowerCase().replace(/[^a-z0-9&]/g, "");
const splitGenres = (g) => (g ? g.split(/\s*[,/;]\s*/).map((s) => s.trim()).filter(Boolean) : []);

/** Group items into a Map<key, agg> */
function tally(items, keyFn, init, add) {
  const map = new Map();
  for (const it of items) {
    for (const k of [].concat(keyFn(it))) {
      if (k == null) continue;
      let agg = map.get(k);
      if (!agg) map.set(k, (agg = init(it, k)));
      add(agg, it);
    }
  }
  return map;
}

const top = (map, by, n = 10) => [...map.values()].sort((a, b) => by(b) - by(a)).slice(0, n);

export function availableYears(json) {
  const years = new Set();
  for (const t of json.tracks) {
    for (const d of [t.playDate, t.skipDate, t.dateAdded]) {
      const y = yearOf(d);
      if (y) years.add(y);
    }
  }
  return [...years].sort((a, b) => b - a);
}

export function defaultYear(json) {
  const counts = new Map();
  for (const t of json.tracks) {
    const y = yearOf(t.playDate);
    if (y) counts.set(y, (counts.get(y) || 0) + t.playCount);
  }
  const years = [...counts.keys()].sort((a, b) => b - a);
  return years[0] ?? availableYears(json)[0] ?? new Date().getFullYear();
}

export function computeStats(json, year) {
  const all = json.tracks;
  const inYear = (d) => yearOf(d) === year;

  const played = all.filter((t) => t.playCount > 0 && inYear(t.playDate));
  const skipped = all.filter((t) => t.skipCount > 0 && inYear(t.skipDate));
  const added = all.filter((t) => inYear(t.dateAdded));

  const totalPlays = sum(played, (t) => t.playCount);
  const totalSkips = sum(skipped, (t) => t.skipCount);
  const listenMs = sum(played, (t) => t.playCount * t.durationMs);
  const minutes = Math.round(listenMs / 60000);

  // ── Top songs / skipped ───────────────────────────────────────────────
  const topSongs = [...played]
    .sort((a, b) => b.playCount - a.playCount || (b.playDate > a.playDate ? 1 : -1))
    .slice(0, 10);
  const topSkipped = [...skipped].sort((a, b) => b.skipCount - a.skipCount).slice(0, 10);

  // ── Artists ───────────────────────────────────────────────────────────
  const artistMap = tally(
    played,
    (t) => artistOf(t),
    (t, k) => ({ name: k, plays: 0, ms: 0, songs: 0, albums: new Map() }),
    (a, t) => {
      a.plays += t.playCount;
      a.ms += t.playCount * t.durationMs;
      a.songs += 1;
      a.albums.set(t.album, (a.albums.get(t.album) || 0) + t.playCount);
    }
  );
  const topArtists = top(artistMap, (a) => a.plays, 12).map((a) => ({
    ...a,
    topAlbum: [...a.albums.entries()].sort((x, y) => y[1] - x[1])[0]?.[0],
    albums: undefined,
  }));

  // ── Albums ────────────────────────────────────────────────────────────
  const mkAlbum = (t, k) => ({ key: k, album: t.album, artist: t.compilation ? "Various Artists" : artistOf(t), plays: 0, songs: 0, year: t.year });
  const albumPlays = tally(played, albumKey, mkAlbum, (a, t) => { a.plays += t.playCount; a.songs += 1; });
  const topAlbums = top(albumPlays, (a) => a.plays, 10);

  const libraryAlbums = tally(all, albumKey, (t, k) => ({ ...mkAlbum(t, k), firstAdded: t.dateAdded }), (a, t) => {
    a.songs += 1;
    if (t.dateAdded && (!a.firstAdded || t.dateAdded < a.firstAdded)) a.firstAdded = t.dateAdded;
  });
  const albumsAdded = [...libraryAlbums.values()].filter((a) => inYear(a.firstAdded));

  // ── Genres ────────────────────────────────────────────────────────────
  const genreSpelling = new Map();
  const genreMap = tally(
    played,
    (t) => splitGenres(t.genre).map((g) => {
      const k = genreKey(g);
      const sp = genreSpelling.get(k) || new Map();
      sp.set(g, (sp.get(g) || 0) + 1);
      genreSpelling.set(k, sp);
      return k;
    }),
    (t, k) => ({ key: k, plays: 0, songs: 0 }),
    (g, t) => { g.plays += t.playCount; g.songs += 1; }
  );
  const genrePlaysTotal = sum([...genreMap.values()], (g) => g.plays) || 1;
  const topGenres = top(genreMap, (g) => g.plays, 10).map((g) => ({
    ...g,
    name: [...genreSpelling.get(g.key).entries()].sort((a, b) => b[1] - a[1])[0][0],
    share: g.plays / genrePlaysTotal,
  }));

  // ── Library-wide ──────────────────────────────────────────────────────
  const libraryArtists = new Set(all.map(artistOf));
  const library = {
    tracks: all.length,
    albums: libraryAlbums.size,
    artists: libraryArtists.size,
    durationMs: sum(all, (t) => t.durationMs),
    sizeBytes: sum(all, (t) => t.sizeBytes),
    loved: all.filter((t) => t.loved).length,
    neverPlayed: all.filter((t) => !t.playCount).length,
    playlists: json.playlists?.length ?? 0,
  };

  // ── Time-of-day & weekday (from last-play timestamps) ─────────────────
  const hours = new Array(24).fill(0);
  const weekdays = new Array(7).fill(0);
  for (const t of played) {
    const d = new Date(t.playDate);
    hours[d.getHours()] += 1;
    weekdays[d.getDay()] += 1;
  }
  const buckets = [
    { name: "Late night", emoji: "🌙", range: [0, 5] },
    { name: "Morning", emoji: "☀️", range: [5, 12] },
    { name: "Afternoon", emoji: "🌤", range: [12, 17] },
    { name: "Evening", emoji: "🌆", range: [17, 21] },
    { name: "Night", emoji: "✨", range: [21, 24] },
  ].map((b) => ({ ...b, count: sum(hours.slice(b.range[0], b.range[1]), (x) => x) }));
  const peakTime = [...buckets].sort((a, b) => b.count - a.count)[0];
  const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const peakDay = DAYS[weekdays.indexOf(Math.max(...weekdays))];

  // ── Months you added music ────────────────────────────────────────────
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const monthAdds = new Array(12).fill(0);
  for (const t of added) monthAdds[new Date(t.dateAdded).getMonth()] += 1;
  const peakAddMonth = monthAdds.some(Boolean) ? MONTHS[monthAdds.indexOf(Math.max(...monthAdds))] : null;

  // ── Decades ───────────────────────────────────────────────────────────
  const decadeMap = tally(
    played.filter((t) => t.year),
    (t) => Math.floor(t.year / 10) * 10,
    (t, k) => ({ decade: k, plays: 0 }),
    (d, t) => { d.plays += t.playCount; }
  );
  const decades = [...decadeMap.values()].sort((a, b) => a.decade - b.decade);
  const topDecade = top(decadeMap, (d) => d.plays, 1)[0] ?? null;

  const withYear = played.filter((t) => t.year > 1900);
  const oldest = withYear.reduce((a, t) => (!a || t.year < a.year ? t : a), null);
  const newest = withYear.reduce((a, t) => (!a || t.year > a.year ? t : a), null);
  const longest = played.reduce((a, t) => (!a || t.durationMs > a.durationMs ? t : a), null);
  const shortest = played.filter((t) => t.durationMs > 20000).reduce((a, t) => (!a || t.durationMs < a.durationMs ? t : a), null);
  const loyal = played.filter((t) => !t.skipCount).sort((a, b) => b.playCount - a.playCount)[0] ?? null;
  const lovedPlayed = played.filter((t) => t.loved).length;
  const freshFinds = played.filter((t) => inYear(t.dateAdded)).length;

  const uniqueArtists = artistMap.size;
  const uniqueAlbums = albumPlays.size;
  const skipRate = totalPlays + totalSkips ? totalSkips / (totalPlays + totalSkips) : 0;
  const topArtistShare = topArtists[0] ? topArtists[0].plays / (totalPlays || 1) : 0;
  const medianYear = withYear.length ? withYear.map((t) => t.year).sort((a, b) => a - b)[Math.floor(withYear.length / 2)] : null;

  const mostSkippedArtist = top(
    tally(skipped, artistOf, (t, k) => ({ name: k, skips: 0 }), (a, t) => { a.skips += t.skipCount; }),
    (a) => a.skips,
    1
  )[0] ?? null;

  // ── Listening personality ─────────────────────────────────────────────
  const personalities = [
    { score: skipRate > 0.3 ? skipRate * 3 : 0, name: "The Channel Surfer", blurb: "Always on the hunt for the next banger. If the intro doesn’t hit, it’s gone." },
    { score: topArtistShare > 0.15 ? topArtistShare * 5 : 0, name: "The Superfan", blurb: `Devoted. ${topArtists[0]?.name ?? "One artist"} basically owes you a backstage pass.` },
    { score: (topSongs[0]?.playCount ?? 0) >= 15 ? (topSongs[0].playCount / 15) : 0, name: "The Replayer", blurb: "When you find a song you love, you wear it out. No shame." },
    { score: medianYear && medianYear < 2002 ? (2002 - medianYear) / 6 : 0, name: "The Time Traveler", blurb: `Your sweet spot is the ${topDecade ? `${String(topDecade.decade).slice(2)}s` : "past"}. They really don’t make ’em like they used to.` },
    { score: topGenres.length >= 8 ? uniqueArtists / Math.max(played.length, 1) * 3 : 0, name: "The Explorer", blurb: `${topGenres.length}+ genres, ${uniqueArtists} artists. Your taste has no borders.` },
    { score: 0.6, name: "The Curator", blurb: "Thoughtful, deliberate, building a library that’s unmistakably yours." },
  ];
  const personality = personalities.sort((a, b) => b.score - a.score)[0];

  // ── Fun facts ─────────────────────────────────────────────────────────
  const facts = [];
  const fmtTime = (ms) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  if (topDecade) facts.push({ big: `${topDecade.decade}s`, label: "Favorite decade", detail: `${Math.round((topDecade.plays / totalPlays) * 100)}% of your plays came from the ${topDecade.decade}s.` });
  if (peakTime?.count) facts.push({ big: `${peakTime.emoji} ${peakTime.name}`, label: "Prime listening time", detail: `Most of your last-played songs were played in the ${peakTime.name.toLowerCase()}, and ${peakDay} was your day.` });
  if (oldest) facts.push({ big: String(oldest.year), label: "Oldest song you played", detail: `“${oldest.name}” by ${oldest.artist}.` });
  if (longest) facts.push({ big: fmtTime(longest.durationMs), label: "Longest song you played", detail: `“${longest.name}” by ${longest.artist}. Commitment.` });
  if (loyal) facts.push({ big: `${loyal.playCount}×`, label: "Never skipped. Not once.", detail: `“${loyal.name}” by ${loyal.artist}: played ${loyal.playCount} times, zero skips.` });
  if (shortest) facts.push({ big: fmtTime(shortest.durationMs), label: "Shortest song you played", detail: `“${shortest.name}”. Blink and you’ll miss it.` });
  if (newest) facts.push({ big: String(newest.year), label: "Newest release you played", detail: `“${newest.name}” by ${newest.artist}.` });
  if (peakAddMonth) facts.push({ big: peakAddMonth, label: "Biggest shopping spree", detail: `You added ${Math.max(...monthAdds).toLocaleString()} songs to your library in ${peakAddMonth}.` });
  if (library.neverPlayed) facts.push({ big: library.neverPlayed.toLocaleString(), label: "Songs still waiting for you", detail: `That’s ${Math.round((library.neverPlayed / library.tracks) * 100)}% of your library, unplayed. Hidden gems?` });
  if (library.loved) facts.push({ big: `♥ ${library.loved.toLocaleString()}`, label: "Loved songs", detail: `${lovedPlayed.toLocaleString()} of them made it into this year’s rotation.` });
  if (mostSkippedArtist) facts.push({ big: mostSkippedArtist.name, label: "Most-skipped artist", detail: `${mostSkippedArtist.skips} skips. It’s not them, it’s you. (Or is it?)` });
  facts.push({ big: `${(library.sizeBytes / 1e9).toFixed(1)} GB`, label: "Library size", detail: `${(library.durationMs / 86400000).toFixed(1)} days of music if you played it all back to back.` });

  return {
    year,
    exportedAt: json.library?.exportedAt,
    totalPlays,
    totalSkips,
    minutes,
    hours: Math.round(listenMs / 3600000),
    days: listenMs / 86400000,
    skipRate,
    uniqueSongs: played.length,
    uniqueArtists,
    uniqueAlbums,
    songsAdded: added.length,
    albumsAdded,
    freshFinds,
    topSongs,
    topSkipped,
    topArtists,
    topAlbums,
    topGenres,
    decades,
    topDecade,
    hours24: hours,
    weekdays,
    peakTime,
    peakDay,
    library,
    personality,
    facts,
  };
}
