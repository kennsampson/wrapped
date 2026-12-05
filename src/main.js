import { gsap } from "gsap";
import "./style.css";
import { availableYears, defaultYear, computeStats, artRef } from "./stats.js";
import { setArtworkEnabled, prefetch } from "./artwork.js";
import { slidesFor } from "./slides.js";
import { Story } from "./story.js";

const $ = (s) => document.querySelector(s);
const screens = { upload: $("#upload"), ready: $("#ready"), story: $("#story") };

let library = null; // parsed JSON
let story = null;
let sourceName = "Library";

function show(name) {
  for (const [k, el] of Object.entries(screens)) el.hidden = k !== name;
  if (name !== "story") {
    document.documentElement.style.setProperty("--glow", "#c8553d");
    gsap.from(screens[name].querySelector(".panel"), { y: 30, opacity: 0, duration: 0.6, ease: "power3.out" });
  }
}

const status = (msg, isError = false) => {
  const el = $("#status");
  el.textContent = msg;
  el.classList.toggle("error", isError);
};

// ── parse (in a Web Worker so the UI stays smooth) ─────────────────────────
function parse(input) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./parser.worker.js", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }) => {
      if (data.type === "progress") status(data.stage === "reading" ? "Reading file…" : "Parsing your library…");
      if (data.type === "done") { worker.terminate(); resolve(data.json); }
      if (data.type === "error") { worker.terminate(); reject(new Error(data.message)); }
    };
    worker.onerror = (e) => { worker.terminate(); reject(new Error(e.message || "Parser crashed")); };
    worker.postMessage(input);
  });
}

async function load(input, name) {
  try {
    status("Reading file…");
    library = await parse(input);
    sourceName = (name || "Library").replace(/\.xml$/i, "");
    status("");
    showReady();
  } catch (err) {
    console.error(err);
    status(err.message, true);
  }
}

// ── upload screen ───────────────────────────────────────────────────────────
const dz = $("#dropzone");
const fileInput = $("#file");
fileInput.addEventListener("change", () => fileInput.files[0] && load(fileInput.files[0], fileInput.files[0].name));
dz.addEventListener("keydown", (e) => (e.key === "Enter" || e.key === " ") && fileInput.click());
["dragenter", "dragover"].forEach((t) => dz.addEventListener(t, (e) => { e.preventDefault(); dz.classList.add("over"); }));
["dragleave", "drop"].forEach((t) => dz.addEventListener(t, (e) => { e.preventDefault(); dz.classList.remove("over"); }));
dz.addEventListener("drop", (e) => {
  const f = e.dataTransfer.files[0];
  if (!f) return;
  if (!/\.xml$/i.test(f.name)) return status("That isn’t an .xml file. Export your library from the Music app first.", true);
  load(f, f.name);
});
// Stop the browser from opening a file dropped outside the zone.
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => e.preventDefault());

$("#art-toggle").addEventListener("change", (e) => setArtworkEnabled(e.target.checked));

if (import.meta.env.DEV) {
  const demo = $("#demo");
  demo.hidden = false;
  demo.addEventListener("click", async () => {
    status("Fetching sample…");
    // Served by the Vite dev server only; never bundled into a build.
    const res = await fetch("/src/data/Library.xml");
    if (!res.ok) return status("No sample at src/data/Library.xml", true);
    load(await res.text(), "Library.xml");
  });
}

// ── ready screen ────────────────────────────────────────────────────────────
function showReady() {
  const years = availableYears(library);
  const def = defaultYear(library);
  const sel = $("#year");
  sel.innerHTML = "";
  for (const y of years) sel.add(new Option(String(y), String(y), y === def, y === def));
  const albums = new Set(library.tracks.map((t) => `${t.albumArtist || t.artist}|${t.album}`)).size;
  const plays = library.tracks.reduce((a, t) => a + t.playCount, 0);
  $("#ready-title").textContent = `${library.tracks.length.toLocaleString()} songs found`;
  $("#ready-stats").innerHTML = "";
  for (const [n, l] of [[albums, "albums"], [plays, "lifetime plays"], [library.playlists.length, "playlists"]]) {
    const d = document.createElement("div");
    d.innerHTML = `<b>${n.toLocaleString()}</b><span>${l}</span>`;
    $("#ready-stats").appendChild(d);
  }
  show("ready");
  warmArtwork(def);
}

let warmedYear = null;
function warmArtwork(year) {
  if (!$("#art-toggle").checked || warmedYear === year) return;
  warmedYear = year;
  const s = computeStats(library, year);
  // Priority = order slides appear in.
  const list = [
    ...s.topAlbums.map((a) => ({ artist: a.artist, album: a.album })),
    ...s.topSongs.map(artRef),
    ...s.topArtists.map((a) => ({ artist: a.name, album: a.topAlbum })),
    ...s.topSkipped.slice(0, 5).map(artRef),
  ];
  const el = $("#art-status");
  prefetch(list, (done, total) => {
    el.textContent = done < total ? `Fetching album artwork… ${done}/${total}` : "Artwork ready ✓";
  });
}
$("#year").addEventListener("change", (e) => warmArtwork(Number(e.target.value)));

function downloadJson() {
  const blob = new Blob([JSON.stringify(library, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${sourceName}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

$("#download").addEventListener("click", downloadJson);
$("#other").addEventListener("click", () => { library = null; fileInput.value = ""; show("upload"); });
$("#start").addEventListener("click", startStory);

// ── story ───────────────────────────────────────────────────────────────────
async function startStory() {
  const year = Number($("#year").value);
  const stats = computeStats(library, year);
  await document.fonts.ready; // SplitText needs final glyph metrics
  show("story");
  story?.destroy();
  story = new Story(screens.story, slidesFor(stats), {
    stats,
    actions: {
      replay: () => story.go(0),
      json: downloadJson,
      restart: () => { story?.destroy(); story = null; show("ready"); },
    },
  });
  story.start();
  if (import.meta.env.DEV) window.__story = story; // handy for debugging slides
}

// ── intro animation for the upload screen ──────────────────────────────────
gsap.from(".logo", { yPercent: 40, opacity: 0, duration: 0.9, ease: "back.out(2)" });
gsap.from(".panel > *:not(.logo)", { y: 20, opacity: 0, stagger: 0.07, duration: 0.6, delay: 0.2 });
gsap.to(".dz-icon", { rotation: 12, y: -6, duration: 1.2, yoyo: true, repeat: -1, ease: "sine.inOut" });
