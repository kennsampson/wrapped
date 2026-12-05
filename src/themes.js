// All colours live here so the whole look can be retuned in one place.
// Warm, editorial palette: ink & bone neutrals with earthy accents.

export const C = {
  ink: "#15130f",
  char: "#1f1c18",
  bone: "#f1ece2",
  paper: "#e8e0d1",
  clay: "#c8553d",
  ember: "#e07a55",
  ochre: "#e3a945",
  moss: "#2e4a3b",
  sage: "#b4c0a2",
  dusk: "#22334a",
  sky: "#a9bfd3",
  plum: "#3a2236",
  rose: "#e6b8a9",
  wine: "#7e2b36",
};

/** Per-slide colours: bg, fg (text), accent. */
export const THEMES = {
  intro:         { bg: C.ink,   fg: C.bone, accent: C.ember },
  plays:         { bg: C.bone,  fg: C.ink,  accent: C.clay },
  minutes:       { bg: C.dusk,  fg: C.bone, accent: C.ochre },
  library:       { bg: C.paper, fg: C.char, accent: C.moss },
  genres:        { bg: C.moss,  fg: C.bone, accent: C.ochre },
  artists:       { bg: C.clay,  fg: C.bone, accent: C.ochre },
  "top-artist":  { bg: C.ink,   fg: C.bone, accent: C.ochre },
  "top-songs":   { bg: C.rose,  fg: "#2a1418", accent: C.wine },
  "top-albums":  { bg: C.plum,  fg: C.bone, accent: C.rose },
  decades:       { bg: C.ochre, fg: C.char, accent: C.plum },
  skips:         { bg: C.sky,   fg: "#13202e", accent: C.clay },
  "top-skipped": { bg: C.char,  fg: C.paper, accent: C.clay },
  personality:   { bg: C.wine,  fg: C.bone, accent: C.ochre },
  summary:       { bg: C.ink,   fg: C.bone, accent: C.ember },
};

export const FACT_THEMES = [
  { bg: C.dusk, fg: C.bone, accent: C.ochre },
  { bg: C.paper, fg: C.char, accent: C.clay },
  { bg: C.moss, fg: C.bone, accent: C.ochre },
];

/** Fun-fact card backgrounds (cycled). */
export const CARD_COLORS = [C.bone, C.ink, C.ochre];

/** Genre ball colours (cycled). */
export const BALL_COLORS = [C.ochre, C.bone, C.sky, C.rose, C.clay, C.sage, "#d98e6a", "#7d93b0", C.wine, "#8fa98a"];
