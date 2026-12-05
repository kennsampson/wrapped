import { gsap } from "gsap";
import { SplitText } from "gsap/SplitText";
import { createWorld } from "./physics.js";
import { createOdometer } from "./odometer.js";
import { coverEl, artistEl, peekArtwork } from "./artwork.js";
import { artRef } from "./stats.js";
import { THEMES, FACT_THEMES, CARD_COLORS, BALL_COLORS, C } from "./themes.js";

gsap.registerPlugin(SplitText);

// ── helpers ─────────────────────────────────────────────────────────────────
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const fmt = (n) => Math.round(n).toLocaleString();
const rand = gsap.utils.random;
const pct = (x) => `${Math.round(x * 100)}%`;

function counter(
  node,
  to,
  { duration = 2, ease = "power2.out", format = fmt } = {},
) {
  const o = { v: 0 };
  node.textContent = format(0);
  return gsap.to(o, {
    v: to,
    duration,
    ease,
    onUpdate: () => (node.textContent = format(o.v)),
  });
}

function split(node, type = "chars") {
  return SplitText.create(node, {
    type: type === "chars" ? "words,chars" : "words",
    mask: type === "chars" ? "words" : "words",
  });
}

const ink = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const l =
    (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return l > 0.6 ? "#15130f" : "#f1ece2";
};

const SKIP_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5l9 7-9 7zM13 5l9 7-9 7z" fill="currentColor"/></svg>`;

function trackRow(t, i, metric) {
  const row = document.createElement("li");
  row.className = "row";
  const { artist, album } = artRef(t);
  const rank = document.createElement("span");
  rank.className = "rank";
  rank.textContent = i + 1;
  row.append(
    rank,
    coverEl(artist, album, { className: "thumb", label: false }),
  );
  const meta = document.createElement("div");
  meta.className = "meta";
  meta.innerHTML = `<strong>${esc(t.name)}</strong><span>${esc(t.artist)}</span>`;
  const m = document.createElement("span");
  m.className = "metric";
  m.textContent = metric;
  row.append(meta, m);
  return row;
}

/**
 * Drop albums whose artwork resolves to an image we already have (different
 * editions/discs often share one cover), and put albums with real art first.
 */
function distinctCovers(list, n) {
  const seen = new Set();
  const known = []; // art already found
  const pending = []; // not looked up yet
  const noArt = []; // known miss → placeholder
  for (const a of list) {
    const url = peekArtwork(a.artist, a.album); // undefined = not looked up yet
    const k = url || `${a.artist}|${a.album}`.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    (url ? known : url === "" ? noArt : pending).push(a);
  }
  // Enough real covers? Use only those rather than padding with placeholders.
  if (known.length >= Math.min(n, 9)) return known.slice(0, n);
  return [...known, ...pending, ...noArt].slice(0, n);
}

const introCandidates = (stats) => [
  ...stats.topAlbums.map((a) => ({ artist: a.artist, album: a.album })),
  ...stats.topSongs.map(artRef),
  ...stats.topArtists.map((a) => ({ artist: a.name, album: a.topAlbum })),
];

const libraryCandidates = (stats) => {
  const topArtistNames = new Set(stats.topArtists.map((a) => a.name));
  // Prefer albums by artists we already looked up (fewer artwork requests).
  const added = [...stats.albumsAdded].sort(
    (a, b) =>
      topArtistNames.has(b.artist) - topArtistNames.has(a.artist) ||
      b.songs - a.songs,
  );
  return (added.length ? added : stats.topAlbums)
    .slice(0, 48)
    .map((a) => ({ artist: a.artist, album: a.album }));
};

/** Everything the story wants artwork for, in the order it appears. */
export function artworkWanted(stats) {
  return [
    ...introCandidates(stats),
    ...stats.topArtists
      .slice(0, 5)
      .map((a) => ({ artist: a.name, photo: true })),
    ...libraryCandidates(stats),
    ...stats.topSkipped.slice(0, 8).map(artRef),
  ];
}

// ── slides ──────────────────────────────────────────────────────────────────
// Each slide: { id, theme, duration (s, Infinity = no auto-advance), when?(stats), build(el, ctx) → { tl, world? } }

export const slides = [
  {
    id: "intro",
    theme: THEMES["intro"],
    duration: 8,
    build(el, { stats }) {
      el.innerHTML = `
        <div class="content center">
          <p class="kicker">Your year in music</p>
          <h1 class="mega year">${stats.year}</h1>
          <h2 class="headline accent">Unwrapped</h2>
          <p class="hint">Tap to continue · Grab the covers</p>
        </div>`;
      const q = gsap.utils.selector(el);
      const world = createWorld(el, { gravity: 1.1 });
      const size = Math.round(world.width * 0.24);
      const albums = distinctCovers(introCandidates(stats), 12);

      const year = split(q(".year")[0]);
      const tl = gsap.timeline();
      tl.from(q(".kicker"), {
        y: 24,
        opacity: 0,
        duration: 0.6,
        ease: "power3.out",
      })
        .from(
          year.chars,
          {
            yPercent: 120,
            rotate: 12,
            stagger: 0.09,
            duration: 0.9,
            ease: "back.out(2.2)",
          },
          "-=0.3",
        )
        .from(
          q(".headline"),
          {
            scale: 0.4,
            opacity: 0,
            duration: 0.8,
            ease: "elastic.out(1, 0.5)",
          },
          "-=0.4",
        )
        .from(q(".hint"), { opacity: 0, duration: 0.6 }, "+=0.2");
      albums.forEach((a, i) =>
        tl.call(
          () =>
            world.add(coverEl(a.artist, a.album), {
              x: rand(size / 2, world.width - size / 2),
              y: -size - rand(0, 120),
              w: size,
              h: size,
              angle: rand(-0.5, 0.5),
            }),
          null,
          0.9 + i * 0.22,
        ),
      );
      return { tl, world };
    },
  },

  {
    id: "plays",
    theme: THEMES["plays"],
    duration: 7,
    build(el, { stats }) {
      el.innerHTML = `
        <div class="shapes"><i class="tri"></i><i class="tri"></i><i class="tri"></i></div>
        <div class="content center">
          <p class="kicker">This year you hit play</p>
          <div class="odo-wrap"></div>
          <h2 class="headline">times.</h2>
          <p class="sub">That’s <b>${fmt(stats.uniqueSongs)}</b> different songs.</p>
        </div>`;
      const q = gsap.utils.selector(el);
      const odo = createOdometer(stats.totalPlays);
      q(".odo-wrap")[0].appendChild(odo.el);
      const tl = gsap.timeline();
      q(".tri").forEach((t, i) => {
        gsap.set(t, {
          left: `${[10, 62, 30][i]}%`,
          top: `${[8, 64, 78][i]}%`,
          scale: [1.4, 2.2, 0.9][i],
        });
        tl.from(
          t,
          { scale: 0, rotate: -90, duration: 1.2, ease: "elastic.out(1, 0.6)" },
          i * 0.1,
        );
        tl.to(
          t,
          { rotate: "+=360", duration: 20 + i * 6, ease: "none", repeat: -1 },
          0,
        );
      });
      tl.from(q(".kicker"), { y: 30, opacity: 0, duration: 0.6 }, 0.2)
        .from(
          odo.el,
          { scale: 0.6, opacity: 0, duration: 0.6, ease: "back.out(2)" },
          0.4,
        )
        .add(odo.tween(2.6), 0.5)
        .from(
          q(".headline"),
          { y: 40, opacity: 0, duration: 0.6, ease: "back.out(2)" },
          2.6,
        )
        .from(q(".sub"), { y: 20, opacity: 0, duration: 0.6 }, 3.2);
      return { tl };
    },
  },

  {
    id: "minutes",
    theme: THEMES["minutes"],
    duration: 8,
    build(el, { stats }) {
      const flights = stats.hours / 14;
      const comparison =
        flights >= 1
          ? `Enough to fly New York → Tokyo <b>${flights.toFixed(1)}</b> times.`
          : `That’s like watching <b>${Math.max(1, Math.round(stats.hours / 2))}</b> feature films back to back.`;
      el.innerHTML = `
        <div class="content center">
          <p class="kicker">That adds up to</p>
          <div class="mega accent num">0</div>
          <h2 class="headline">minutes of music</h2>
          <ul class="bullets">
            <li>That’s <b>${fmt(stats.hours)}</b> hours.</li>
            <li>Or <b>${stats.days.toFixed(1)}</b> full days with your headphones on.</li>
            <li>${comparison}</li>
          </ul>
        </div>
        <div class="eq">${"<i></i>".repeat(24)}</div>`;
      const q = gsap.utils.selector(el);
      const tl = gsap.timeline();
      tl.from(q(".kicker"), { y: 30, opacity: 0, duration: 0.5 })
        .add(
          counter(q(".num")[0], stats.minutes, {
            duration: 2.4,
            ease: "expo.out",
          }),
          0.3,
        )
        .from(
          q(".num"),
          { scale: 0.5, duration: 1, ease: "elastic.out(1, 0.5)" },
          0.3,
        )
        .from(q(".headline"), { y: 30, opacity: 0, duration: 0.6 }, 1)
        .from(
          q(".bullets li"),
          {
            x: -40,
            opacity: 0,
            stagger: 0.5,
            duration: 0.6,
            ease: "back.out(2)",
          },
          2,
        )
        .from(
          q(".eq i"),
          { scaleY: 0, stagger: { each: 0.02, from: "center" }, duration: 0.5 },
          0.2,
        );
      q(".eq i").forEach((bar) =>
        tl.to(
          bar,
          {
            scaleY: () => rand(0.15, 1),
            duration: () => rand(0.25, 0.6),
            ease: "sine.inOut",
            repeat: -1,
            repeatRefresh: true,
            yoyo: true,
          },
          0.8,
        ),
      );
      return { tl };
    },
  },

  {
    id: "library",
    theme: THEMES["library"],
    duration: 9,
    build(el, { stats }) {
      const lib = stats.library;
      el.innerHTML = `
        <div class="content top">
          <p class="kicker">The collection</p>
          <h1 class="mega accent num">0</h1>
          <h2 class="headline">albums in your library</h2>
          <p class="sub">${fmt(lib.tracks)} songs · ${fmt(lib.artists)} artists · ${(lib.sizeBytes / 1e9).toFixed(1)} GB</p>
          <div class="pills">
            <span class="pill">+${fmt(stats.albumsAdded.length)} albums added in ${stats.year}</span>
            <span class="pill alt">+${fmt(stats.songsAdded)} songs</span>
          </div>
        </div>
        <div class="shelf"></div>`;
      const q = gsap.utils.selector(el);
      const pool = distinctCovers(libraryCandidates(stats), 24);
      const perRow = Math.max(1, Math.ceil(pool.length / 3));
      const shelf = q(".shelf")[0];
      const rows = [0, 1, 2].map((r) => {
        const row = document.createElement("div");
        row.className = "shelf-row";
        let fill = pool.slice(r * perRow, r * perRow + perRow);
        if (!fill.length) fill = pool;
        // a short row must repeat to span the card; repeat as a block, never adjacent twins
        while (fill.length && fill.length < 6) fill = [...fill, ...fill];
        // two copies back to back for a seamless loop
        for (const a of [...fill, ...fill])
          row.appendChild(coverEl(a.artist, a.album, { label: false }));
        shelf.appendChild(row);
        return row;
      });
      const tl = gsap.timeline();
      tl.from(q(".kicker"), { y: 20, opacity: 0, duration: 0.5 })
        .add(counter(q(".num")[0], lib.albums, { duration: 2 }), 0.2)
        .from(q(".headline"), { y: 20, opacity: 0, duration: 0.5 }, 0.5)
        .from(q(".sub"), { opacity: 0, duration: 0.5 }, 0.9)
        .from(
          q(".pill"),
          {
            scale: 0,
            rotate: -8,
            stagger: 0.2,
            duration: 0.6,
            ease: "back.out(3)",
          },
          2.2,
        )
        .from(
          rows,
          {
            xPercent: (i) => (i % 2 ? -60 : 60),
            opacity: 0,
            stagger: 0.15,
            duration: 1.2,
            ease: "power3.out",
          },
          0.4,
        );
      rows.forEach((row, i) =>
        tl.fromTo(
          row,
          { xPercent: i % 2 ? -50 : 0 },
          {
            xPercent: i % 2 ? 0 : -50,
            duration: 26 + i * 6,
            ease: "none",
            repeat: -1,
          },
          0,
        ),
      );
      return { tl };
    },
  },

  // {
  //   id: "genres",
  //   theme: THEMES["genres"],
  //   duration: 9,
  //   when: (s) => s.topGenres.length > 0,
  //   build(el, { stats }) {
  //     // Top 7, sized against each other (labels still show share of all plays).
  //     const layers = stats.topGenres.slice(0, 7).map((g) => ({ name: g.name, share: g.share }));
  //     el.innerHTML = `
  //       <div class="content top">
  //         <p class="kicker">Your sound, layered</p>
  //         <h1 class="headline xl">Top genres</h1>
  //         <p class="sub">${esc(stats.topGenres[0].name)} led the way with ${pct(stats.topGenres[0].share)} of your plays.</p>
  //       </div>
  //       <div class="layers">${layers
  //         .map((g, i) => {
  //           const bg = BALL_COLORS[i % BALL_COLORS.length];
  //           return `<div class="layer" style="flex-grow:${g.share};background:${bg};color:${ink(bg)}"><span>${esc(g.name)}</span><em>${pct(g.share)}</em></div>`;
  //         })
  //         .join("")}</div>`;
  //     const q = gsap.utils.selector(el);
  //     const tl = gsap.timeline();
  //     tl.from(q(".kicker"), { y: 20, opacity: 0, duration: 0.5 })
  //       .from(split(q(".headline")[0]).chars, { yPercent: 110, stagger: 0.03, duration: 0.6, ease: "back.out(2)" }, 0.1)
  //       .from(q(".sub"), { opacity: 0, y: 10, duration: 0.5 }, 0.8)
  //       // layers pour in from the top and settle onto the stack, bottom first
  //       .from(q(".layer"), { y: () => -el.clientHeight, duration: 0.9, stagger: 0.28, ease: "bounce.out" }, 0.5)
  //       .from(q(".layer > *"), { opacity: 0, x: -12, stagger: 0.14, duration: 0.4 }, 1.6);
  //     return { tl };
  //   },
  // },

  {
    id: "artists",
    theme: THEMES["artists"],
    duration: 9,
    when: (s) => s.topArtists.length > 0,
    build(el, { stats }) {
      const list = stats.topArtists.slice(0, 10);
      // festival-poster tiers: headliner, then progressively smaller lines
      const tiers = [
        list.slice(0, 1),
        list.slice(1, 3),
        list.slice(3, 6),
        list.slice(6, 10),
      ].filter((t) => t.length);
      const more = Math.max(0, stats.uniqueArtists - list.length);
      el.innerHTML = `
        <div class="content center poster">
          <p class="kicker">${stats.year} lineup · your top artists</p>
          <div class="poster-rule"></div>
          ${tiers.map((t, i) => `<p class="tier tier-${i}">${t.map((a) => `<span>${esc(a.name)}</span>`).join("<i>✦</i>")}</p>`).join("")}
          <div class="poster-rule"></div>
          ${more ? `<p class="poster-more">+ ${fmt(more)} more artists</p>` : ""}
        </div>`;
      const q = gsap.utils.selector(el);
      const tl = gsap.timeline();
      tl.from(q(".kicker"), { y: -20, opacity: 0, duration: 0.5 }).from(
        q(".poster-rule"),
        { scaleX: 0, duration: 0.8, ease: "power3.inOut", stagger: 0.1 },
        0.2,
      );
      // reveal from the bottom of the bill up, so the headliner lands last
      [...q(".tier")].reverse().forEach((tier, i) => {
        tl.from(
          tier.querySelectorAll("span, i"),
          {
            yPercent: 120,
            opacity: 0,
            stagger: 0.08,
            duration: 0.6,
            ease: "back.out(2)",
          },
          0.6 + i * 0.55,
        );
      });
      tl.from(
        q(".tier-0 span"),
        { scale: 1.6, duration: 0.9, ease: "elastic.out(1, 0.45)" },
        "-=0.5",
      )
        .from(q(".poster-more"), { opacity: 0, duration: 0.5 }, "-=0.2")
        .to(q(".tier-0"), {
          letterSpacing: "0.02em",
          duration: 2,
          yoyo: true,
          repeat: -1,
          ease: "sine.inOut",
        });
      return { tl };
    },
  },

  {
    id: "top-artist",
    theme: THEMES["top-artist"],
    duration: 9,
    when: (s) => s.topArtists.length > 0,
    build(el, { stats }) {
      const a = stats.topArtists[0];
      const share = a.plays / (stats.totalPlays || 1);
      el.innerHTML = `
        <div class="content center">
          <p class="kicker">Your #1 artist was</p>
          <div class="spot-cover"></div>
          <h1 class="headline xl accent name">${esc(a.name)}</h1>
          <p class="sub"><b>${fmt(a.plays)}</b> plays · <b>${fmt(a.songs)}</b> songs · <b>${fmt(a.ms / 60000)}</b> minutes</p>
          <p class="sub dim">That’s ${pct(share)} of everything you played.</p>
          <ol class="mini">${stats.topArtists
            .slice(1, 5)
            .map(
              (x, i) =>
                `<li><span>${i + 2}</span><b class="avatar"></b>${esc(x.name)}<em>${fmt(x.plays)}</em></li>`,
            )
            .join("")}</ol>
        </div>`;
      const q = gsap.utils.selector(el);
      // Artist photo (Wikidata), falling back to their most-played album cover.
      const cover = artistEl(a.name, a.topAlbum, { className: "big" });
      q(".spot-cover")[0].appendChild(cover);
      q(".mini .avatar").forEach((slot, i) => {
        const x = stats.topArtists[i + 1];
        slot.replaceWith(artistEl(x.name, x.topAlbum, { className: "avatar" }));
      });
      const tl = gsap.timeline();
      tl.from(q(".kicker"), { y: 20, opacity: 0, duration: 0.5 })
        .from(
          cover,
          {
            rotationY: 180,
            scale: 0.3,
            opacity: 0,
            duration: 1.3,
            ease: "power4.out",
            transformPerspective: 800,
          },
          0.2,
        )
        .from(
          split(q(".name")[0]).chars,
          { yPercent: 110, stagger: 0.04, duration: 0.7, ease: "back.out(2)" },
          0.9,
        )
        .from(
          q(".sub"),
          { y: 20, opacity: 0, stagger: 0.3, duration: 0.5 },
          1.6,
        )
        .from(
          q(".mini li"),
          {
            x: 40,
            opacity: 0,
            stagger: 0.15,
            duration: 0.5,
            ease: "power3.out",
          },
          2.6,
        )
        .to(
          cover,
          {
            rotation: 3,
            y: -6,
            duration: 2.5,
            yoyo: true,
            repeat: -1,
            ease: "sine.inOut",
          },
          1.5,
        );
      return { tl };
    },
  },

  {
    id: "top-songs",
    theme: THEMES["top-songs"],
    duration: 10,
    when: (s) => s.topSongs.length > 0,
    build(el, { stats }) {
      const [first] = stats.topSongs;
      el.innerHTML = `
        <div class="content top">
          <p class="kicker">Your top songs</p>
          <div class="hero-song">
            <div class="hero-cover"></div>
            <div><p class="label">#1 · ${fmt(first.playCount)} plays</p><h2 class="headline">${esc(first.name)}</h2><p class="sub">${esc(first.artist)}</p></div>
          </div>
          <ol class="rows"></ol>
        </div>`;
      const q = gsap.utils.selector(el);
      const { artist, album } = artRef(first);
      const hero = coverEl(artist, album, { label: false });
      q(".hero-cover")[0].appendChild(hero);
      const ol = q(".rows")[0];
      stats.topSongs
        .slice(1, 6)
        .forEach((t, i) =>
          ol.appendChild(trackRow(t, i + 1, `${fmt(t.playCount)} plays`)),
        );
      const tl = gsap.timeline();
      tl.from(q(".kicker"), { y: 20, opacity: 0, duration: 0.5 })
        .from(
          hero,
          { scale: 0, rotation: -20, duration: 1, ease: "back.out(1.8)" },
          0.2,
        )
        .from(
          q(".hero-song .label, .hero-song .headline, .hero-song .sub"),
          { x: 30, opacity: 0, stagger: 0.12, duration: 0.5 },
          0.5,
        )
        .from(
          q(".row"),
          {
            x: 120,
            rotation: 4,
            opacity: 0,
            stagger: 0.18,
            duration: 0.6,
            ease: "back.out(1.6)",
          },
          1.4,
        );
      return { tl };
    },
  },

  {
    id: "top-albums",
    theme: THEMES["top-albums"],
    duration: 10,
    when: (s) => s.topAlbums.length > 0,
    build(el, { stats }) {
      const list = stats.topAlbums.slice(0, 6);
      const n = list.length;
      el.innerHTML = `
        <div class="content top">
          <p class="kicker">Front to back</p>
          <h1 class="headline xl">Top albums</h1>
        </div>
        <div class="carousel"><div class="ring"></div></div>
        <div class="carousel-caption"><span class="cap-rank"></span><strong class="cap-title"></strong><span class="cap-artist"></span><em class="cap-plays"></em></div>`;
      const q = gsap.utils.selector(el);
      const ring = q(".ring")[0];
      const size = Math.min(el.clientWidth * 0.46, 220);
      const step = 360 / Math.max(n, 3);
      const radius =
        Math.round(size / 2 / Math.tan(Math.PI / Math.max(n, 3))) + 24;
      const covers = list.map((a, i) => {
        const c = coverEl(a.artist, a.album, { label: false });
        // GSAP translates before it rotates, so place each cover on the circle and turn it to face out.
        const ang = (i * step * Math.PI) / 180;
        gsap.set(c, {
          width: size,
          height: size,
          xPercent: -50,
          yPercent: -50,
          x: Math.sin(ang) * radius,
          z: Math.cos(ang) * radius,
          rotationY: i * step,
        });
        ring.appendChild(c);
        return c;
      });
      const caption = (i) => {
        const a = list[i];
        q(".cap-rank")[0].textContent = `#${i + 1}`;
        q(".cap-title")[0].textContent = a.album;
        q(".cap-artist")[0].textContent = a.artist;
        q(".cap-plays")[0].textContent = `${fmt(a.plays)} plays`;
      };
      caption(0);
      gsap.set(ring, { z: -radius });
      const tl = gsap.timeline();
      tl.from(q(".kicker"), { y: 20, opacity: 0, duration: 0.5 })
        .from(
          split(q(".headline")[0]).chars,
          { yPercent: 110, stagger: 0.04, duration: 0.6, ease: "back.out(2)" },
          0.1,
        )
        .from(
          ring,
          { rotationY: 200, opacity: 0, duration: 1.6, ease: "power3.out" },
          0.2,
        )
        .from(
          q(".carousel-caption > *"),
          { y: 16, opacity: 0, stagger: 0.08, duration: 0.4 },
          1.4,
        );
      for (let i = 1; i < n; i++) {
        const at = 1.6 + i * 1.5;
        tl.to(
          q(".carousel-caption > *"),
          { opacity: 0, y: -10, duration: 0.2, stagger: 0.03 },
          at,
        )
          .to(
            ring,
            { rotationY: -i * step, duration: 0.9, ease: "power3.inOut" },
            at,
          )
          .call(() => caption(i), null, at + 0.35)
          .to(
            q(".carousel-caption > *"),
            { opacity: 1, y: 0, duration: 0.3, stagger: 0.05 },
            at + 0.4,
          );
      }
      return { tl };
    },
  },

  {
    id: "decades",
    theme: THEMES["decades"],
    duration: 7,
    when: (s) => s.decades.length > 1,
    build(el, { stats }) {
      const max = Math.max(...stats.decades.map((d) => d.plays));
      el.innerHTML = `
        <div class="content top">
          <p class="kicker">Time machine</p>
          <h1 class="headline xl">You lived in the <span class="accent">${stats.topDecade.decade}s</span></h1>
          <p class="sub">${pct(stats.topDecade.plays / stats.totalPlays)} of your plays came out of that decade.</p>
        </div>
        <div class="bars">${stats.decades
          .map(
            (d) =>
              `<div class="bar${d === stats.topDecade ? " top" : ""}"><em>${fmt(d.plays)}</em><i style="height:${(d.plays / max) * 100}%"></i><span>’${String(d.decade).slice(2)}s</span></div>`,
          )
          .join("")}</div>`;
      const q = gsap.utils.selector(el);
      const tl = gsap.timeline();
      tl.from(q(".kicker"), { y: 20, opacity: 0, duration: 0.5 })
        .from(q(".headline"), { y: 30, opacity: 0, duration: 0.6 }, 0.1)
        .from(q(".sub"), { opacity: 0, duration: 0.5 }, 0.6)
        .from(
          q(".bar i"),
          {
            scaleY: 0,
            transformOrigin: "bottom",
            stagger: 0.12,
            duration: 1,
            ease: "elastic.out(1, 0.6)",
          },
          0.6,
        )
        .from(
          q(".bar em"),
          { opacity: 0, y: 10, stagger: 0.12, duration: 0.4 },
          1.2,
        );
      return { tl };
    },
  },

  {
    id: "skips",
    theme: THEMES["skips"],
    duration: 8,
    build(el, { stats }) {
      const r = stats.skipRate;
      const verdict =
        r < 0.1
          ? "Ride or die. You let songs play out."
          : r < 0.25
            ? "Picky, but fair."
            : r < 0.4
              ? "You know exactly what you want."
              : "Ruthless. Absolutely ruthless.";
      const songs = (
        stats.topSkipped.length ? stats.topSkipped : stats.topSongs
      ).slice(0, 8);
      el.innerHTML = `
        <div class="content top">
          <p class="kicker">Next! Next! Next!</p>
          <h2 class="headline">You skipped</h2>
          <h1 class="mega accent num">0</h1>
          <h2 class="headline">times.</h2>
          <p class="sub">Skip rate <b>${pct(r)}</b>. ${verdict}</p>
        </div>
        <div class="player">
          <div class="np">
            <div class="np-covers"></div>
            <div class="np-meta"><strong></strong><span></span></div>
          </div>
          <div class="np-bar"><i></i></div>
          <div class="np-controls">
            <span class="ctl">${SKIP_ICON}</span>
            <span class="ctl play"><b></b><b></b></span>
            <span class="ctl skip">${SKIP_ICON}</span>
          </div>
        </div>`;
      const q = gsap.utils.selector(el);
      const covers = songs.map((t) => {
        const { artist, album } = artRef(t);
        const c = coverEl(artist, album, { label: false });
        q(".np-covers")[0].appendChild(c);
        return c;
      });
      const show = (i) => {
        covers.forEach((c, k) => (c.style.opacity = k === i ? 1 : 0));
        q(".np-meta strong")[0].textContent = songs[i]?.name ?? "";
        q(".np-meta span")[0].textContent = songs[i]?.artist ?? "";
      };
      show(0);
      const tl = gsap.timeline();
      tl.from(q(".kicker"), { y: 20, opacity: 0, duration: 0.5 })
        .from(q(".headline")[0], { y: 20, opacity: 0, duration: 0.5 }, 0.2)
        .add(
          counter(q(".num")[0], stats.totalSkips, {
            duration: 5.5,
            ease: "power1.inOut",
          }),
          0.6,
        )
        .from(q(".headline")[1], { y: 20, opacity: 0, duration: 0.5 }, 1.2)
        .from(q(".sub"), { opacity: 0, duration: 0.5 }, 1.6)
        .from(
          q(".player"),
          { y: 80, opacity: 0, duration: 0.7, ease: "back.out(1.6)" },
          0.3,
        );
      // mash the skip button: each song barely starts before it's gone
      const bar = q(".np-bar i")[0];
      const skipBtn = q(".ctl.skip")[0];
      const meta = q(".np")[0];
      let t = 1;
      for (let k = 1; k < 14; k++) {
        const listen = gsap.utils.random(0.25, 0.55);
        tl.fromTo(
          bar,
          { scaleX: 0 },
          {
            scaleX: gsap.utils.random(0.08, 0.4),
            duration: listen,
            ease: "none",
          },
          t,
        )
          .to(
            skipBtn,
            {
              scale: 0.78,
              duration: 0.08,
              yoyo: true,
              repeat: 1,
              ease: "power2.in",
            },
            t + listen,
          )
          .to(
            meta,
            { x: -30, opacity: 0, duration: 0.12, ease: "power2.in" },
            t + listen + 0.02,
          )
          .call(() => show(k % songs.length), null, t + listen + 0.14)
          .fromTo(
            meta,
            { x: 30, opacity: 0 },
            { x: 0, opacity: 1, duration: 0.16, ease: "power2.out" },
            t + listen + 0.15,
          );
        t += listen + 0.32;
      }
      return { tl };
    },
  },

  {
    id: "top-skipped",
    theme: THEMES["top-skipped"],
    duration: 9,
    when: (s) => s.topSkipped.length > 0,
    build(el, { stats }) {
      const list = stats.topSkipped.slice(0, 5);
      el.innerHTML = `
        <div class="content top">
          <p class="kicker">It’s not you, it’s them</p>
          <h1 class="headline xl">Songs you couldn’t commit to</h1>
        </div>
        <div class="deck"></div>`;
      const q = gsap.utils.selector(el);
      const deck = q(".deck")[0];
      // build bottom → top so the #1 most-skipped is on top
      const cards = [...list]
        .reverse()
        .map((t) => {
          const card = document.createElement("div");
          card.className = "swipe-card";
          const { artist, album } = artRef(t);
          card.appendChild(coverEl(artist, album, { label: false }));
          const meta = document.createElement("div");
          meta.className = "swipe-meta";
          meta.innerHTML = `<strong>${esc(t.name)}</strong><span>${esc(t.artist)}</span><em>${t.skipCount}× skipped</em>`;
          card.appendChild(meta);
          deck.appendChild(card);
          return card;
        })
        .reverse(); // cards[0] = top of deck
      const place = (from) =>
        cards.forEach((c, k) => {
          const d = Math.max(0, k - from);
          return gsap.set(c, {
            y: d * 14,
            scale: 1 - d * 0.05,
            zIndex: cards.length - k,
          });
        });
      place(0);
      const tl = gsap.timeline();
      tl.from(q(".kicker"), { y: 20, opacity: 0, duration: 0.5 })
        .from(q(".headline"), { y: 30, opacity: 0, duration: 0.6 }, 0.1)
        .from(
          [...cards].reverse(),
          {
            y: 400,
            rotation: () => gsap.utils.random(-12, 12),
            opacity: 0,
            stagger: 0.1,
            duration: 0.7,
            ease: "back.out(1.4)",
          },
          0.4,
        );
      cards.slice(0, -1).forEach((card, i) => {
        const at = 2 + i * 1.3;
        const dir = i % 2 ? 1 : -1;
        tl.to(
          card,
          {
            x: dir * el.clientWidth * 1.2,
            rotation: dir * 28,
            duration: 0.55,
            ease: "power2.in",
          },
          at,
        );
        cards.slice(i + 1).forEach((c, k) =>
          tl.to(
            c,
            {
              y: k * 14,
              scale: 1 - k * 0.05,
              duration: 0.4,
              ease: "back.out(2)",
            },
            at + 0.25,
          ),
        );
      });
      return { tl };
    },
  },

  // Fun-fact slides are generated below (3 facts per slide).

  {
    id: "personality",
    theme: THEMES["personality"],
    duration: 9,
    build(el, { stats }) {
      const p = stats.personality;
      el.innerHTML = `
        <div class="burst"></div>
        <div class="content center">
          <p class="kicker">Your listening personality</p>
          <h1 class="headline xxl accent name">${esc(p.name)}</h1>
          <p class="sub">${esc(p.blurb)}</p>
          <div class="pills">
            <span class="pill">${fmt(stats.uniqueArtists)} artists</span>
            <span class="pill">${stats.topGenres.length} genres</span>
            <span class="pill">${pct(stats.skipRate)} skip rate</span>
          </div>
        </div>`;
      const q = gsap.utils.selector(el);
      const tl = gsap.timeline();
      tl.from(q(".burst"), {
        scale: 0,
        duration: 1.2,
        ease: "elastic.out(1, 0.5)",
      })
        .to(
          q(".burst"),
          { rotation: 360, duration: 30, ease: "none", repeat: -1 },
          0,
        )
        .from(q(".kicker"), { y: 20, opacity: 0, duration: 0.5 }, 0.3)
        .from(
          split(q(".name")[0]).chars,
          {
            yPercent: 120,
            rotation: () => rand(-30, 30),
            stagger: 0.05,
            duration: 0.8,
            ease: "back.out(2.4)",
          },
          0.6,
        )
        .from(q(".sub"), { y: 20, opacity: 0, duration: 0.6 }, 1.6)
        .from(
          q(".pill"),
          { scale: 0, stagger: 0.15, duration: 0.5, ease: "back.out(3)" },
          2.2,
        );
      return { tl };
    },
  },

  {
    id: "summary",
    theme: THEMES["summary"],
    duration: Infinity,
    build(el, { stats, actions }) {
      el.innerHTML = `
        <div class="content summary">
          <div class="sum-head">
            <div class="sum-cover"></div>
            <div><p class="kicker">${stats.year} Unwrapped</p><h2 class="headline">${esc(stats.personality.name)}</h2></div>
          </div>
          <div class="sum-cols">
            <div><h3>Top artists</h3><ol>${stats.topArtists
              .slice(0, 5)
              .map((a) => `<li>${esc(a.name)}</li>`)
              .join("")}</ol></div>
            <div><h3>Top songs</h3><ol>${stats.topSongs
              .slice(0, 5)
              .map((t) => `<li>${esc(t.name)}</li>`)
              .join("")}</ol></div>
          </div>
          <div class="sum-stats">
            <div><h3>Minutes</h3><b>${fmt(stats.minutes)}</b></div>
            <div><h3>Plays</h3><b>${fmt(stats.totalPlays)}</b></div>
            <div><h3>Skips</h3><b>${fmt(stats.totalSkips)}</b></div>
            <div><h3>Top genre</h3><b>${esc(stats.topGenres[0]?.name ?? "—")}</b></div>
          </div>
          <div class="actions">
            <button data-act="replay">↺ Replay</button>
            <button data-act="json">⬇ Download JSON</button>
            <button data-act="restart">Another year / file</button>
          </div>
          <p class="footnote">Apple’s export keeps lifetime play &amp; skip counts plus the <em>last</em> play date, so “this year” counts songs last played or skipped in ${stats.year}.</p>
        </div>`;
      const q = gsap.utils.selector(el);
      const a = stats.topAlbums[0];
      if (a)
        q(".sum-cover")[0].appendChild(
          coverEl(a.artist, a.album, { label: false }),
        );
      q("[data-act]").forEach((b) =>
        b.addEventListener("click", () => actions[b.dataset.act]?.()),
      );
      const tl = gsap.timeline();
      tl.from(q(".sum-head > *"), {
        y: 30,
        opacity: 0,
        stagger: 0.15,
        duration: 0.6,
        ease: "back.out(2)",
      })
        .from(
          q(".sum-cols li"),
          { x: -20, opacity: 0, stagger: 0.05, duration: 0.4 },
          0.4,
        )
        .from(
          q(".sum-stats > div"),
          {
            scale: 0.6,
            opacity: 0,
            stagger: 0.1,
            duration: 0.5,
            ease: "back.out(2)",
          },
          0.9,
        )
        .from(
          q(".actions button, .footnote"),
          { y: 20, opacity: 0, stagger: 0.08, duration: 0.4 },
          1.3,
        );
      return { tl };
    },
  },
];

const FACT_TITLES = [
  "Did you know?",
  "And another thing…",
  "One more for the road",
];

// Layout A: cards rise in one after another
function factCards(el, facts, idx) {
  el.innerHTML = `
    <div class="content top">
      <p class="kicker">Fun facts · ${idx + 1}</p>
      <h1 class="headline xl">${FACT_TITLES[idx]}</h1>
      <div class="facts">${facts
        .map((f, i) => {
          const bg = CARD_COLORS[i % CARD_COLORS.length];
          return `<div class="fact" style="background:${bg};color:${ink(bg)}"><p class="label">${esc(f.label)}</p><b>${esc(f.big)}</b><p>${esc(f.detail)}</p></div>`;
        })
        .join("")}</div>
    </div>`;
  const q = gsap.utils.selector(el);
  return gsap
    .timeline()
    .from(q(".kicker"), { y: 20, opacity: 0, duration: 0.5 })
    .from(q(".headline"), { y: 30, opacity: 0, duration: 0.6 }, 0.1)
    .from(
      q(".fact"),
      // 2D slide + fade only: a 3D flip changes the card's projected scale every
      // frame, which forces the browser to re-rasterise its text and shadow (the stutter).
      { y: 60, opacity: 0, stagger: 0.45, duration: 0.8, ease: "power3.out" },
      0.7,
    );
}

// Layout B: one giant fact at a time, like flash cards
function factSolo(el, facts, idx) {
  el.innerHTML = `
    <div class="content center">
      <p class="kicker">Fun facts · ${idx + 1} — ${FACT_TITLES[idx]}</p>
      <div class="solo-stage">${facts
        .map(
          (f) =>
            `<div class="solo"><p class="label">${esc(f.label)}</p><b class="accent">${esc(f.big)}</b><p>${esc(f.detail)}</p></div>`,
        )
        .join("")}</div>
      <div class="solo-dots">${facts.map(() => "<i></i>").join("")}</div>
    </div>`;
  const q = gsap.utils.selector(el);
  const solos = q(".solo");
  const dots = q(".solo-dots i");
  const tl = gsap
    .timeline()
    .from(q(".kicker"), { y: 20, opacity: 0, duration: 0.5 });
  gsap.set(solos, { opacity: 0 });
  solos.forEach((s, i) => {
    const at = 0.4 + i * 2.8;
    const big = s.querySelector("b");
    tl.fromTo(s, { opacity: 0 }, { opacity: 1, duration: 0.01 }, at)
      .from(big, { y: 50, opacity: 0, duration: 0.7, ease: "power3.out" }, at)
      .from(
        s.querySelectorAll("p"),
        { y: 20, opacity: 0, stagger: 0.1, duration: 0.4 },
        at + 0.25,
      )
      .to(dots[i], { scale: 1.6, opacity: 1, duration: 0.3 }, at);
    if (i < solos.length - 1) {
      tl.to(
        s,
        { yPercent: -30, opacity: 0, duration: 0.4, ease: "power2.in" },
        at + 2.4,
      ).to(dots[i], { scale: 1, opacity: 0.35, duration: 0.3 }, at + 2.4);
    }
  });
  return tl;
}

// Layout C: notes pinned to a board, dropped in at angles
function factNotes(el, facts, idx) {
  const spots = [
    { left: "6%", top: "31%", rot: -5 },
    { left: "22%", top: "52%", rot: 4 },
    { left: "8%", top: "72%", rot: -2 },
  ];
  const colors = [C.bone, C.ochre, C.rose];
  el.innerHTML = `
    <div class="content top">
      <p class="kicker">Fun facts · ${idx + 1}</p>
      <h1 class="headline xl">${FACT_TITLES[idx]}</h1>
    </div>
    ${facts
      .map((f, i) => {
        const sp = spots[i % spots.length];
        const bg = colors[i % colors.length];
        return `<div class="note" style="left:${sp.left};top:${sp.top};--rot:${sp.rot}deg;background:${bg};color:${ink(bg)}"><i class="tape"></i><p class="label">${esc(f.label)}</p><b>${esc(f.big)}</b><p>${esc(f.detail)}</p></div>`;
      })
      .join("")}`;
  const q = gsap.utils.selector(el);
  const notes = q(".note");
  gsap.set(notes, {
    rotation: (i, n) => parseFloat(n.style.getPropertyValue("--rot")),
  });
  return gsap
    .timeline()
    .from(q(".kicker"), { y: 20, opacity: 0, duration: 0.5 })
    .from(q(".headline"), { y: 30, opacity: 0, duration: 0.6 }, 0.1)
    .from(
      notes,
      {
        y: -el.clientHeight,
        rotation: "+=25",
        duration: 0.9,
        stagger: 0.9,
        ease: "back.out(1.1)",
      },
      0.6,
    )
    .from(
      q(".tape"),
      { scaleX: 0, stagger: 0.9, duration: 0.3, ease: "power2.out" },
      1.3,
    );
}

const FACT_LAYOUTS = [factCards, factSolo];

function factSlide(facts, idx) {
  return {
    id: `facts-${idx}`,
    theme: FACT_THEMES[idx % FACT_THEMES.length],
    duration: idx === 1 ? 9.2 : 8,
    build(el) {
      return { tl: FACT_LAYOUTS[idx % FACT_LAYOUTS.length](el, facts, idx) };
    },
  };
}

/** Slides applicable to these stats, with fun-fact slides inserted before the personality reveal. */
export function slidesFor(stats) {
  const base = slides.filter((s) => !s.when || s.when(stats));
  const chunks = [];
  for (let i = 0; i < Math.min(stats.facts.length, 9); i += 3)
    chunks.push(stats.facts.slice(i, i + 3));
  const factSlides = chunks.map(factSlide);
  const at = base.findIndex((s) => s.id === "personality");
  base.splice(at, 0, ...factSlides);
  return base;
}
