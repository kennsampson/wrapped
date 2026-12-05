import { gsap } from "gsap";

/**
 * Story-style player. Tap right → next, tap left → back, hold → pause,
 * arrow keys / space also work. Taps on physics bodies are left for dragging.
 */
export class Story {
  constructor(root, slides, ctx) {
    this.root = root;
    this.slides = slides;
    this.ctx = ctx;
    this.i = -1;
    this.current = null;
    this.paused = false;

    root.innerHTML = `
      <div class="story">
        <div class="progress">${slides.map(() => `<div class="seg"><i></i></div>`).join("")}</div>
        <div class="story-ui">
          <button class="icon-btn" data-ui="pause" aria-label="Pause">❚❚</button>
          <button class="icon-btn" data-ui="close" aria-label="Close">✕</button>
        </div>
        <div class="stage"></div>
      </div>`;
    this.storyEl = root.querySelector(".story");
    this.stage = root.querySelector(".stage");
    this.fills = [...root.querySelectorAll(".seg i")];
    this.pauseBtn = root.querySelector('[data-ui="pause"]');
    this.pauseBtn.addEventListener("click", () => this.setPaused(!this.paused));
    root.querySelector('[data-ui="close"]').addEventListener("click", () => ctx.actions.restart());

    this.onKey = (e) => {
      if (e.key === "ArrowRight") this.next();
      else if (e.key === "ArrowLeft") this.prev();
      else if (e.key === " ") { e.preventDefault(); this.setPaused(!this.paused); }
      else if (e.key === "Escape") ctx.actions.restart();
    };
    this.onVis = () => document.hidden && this.setPaused(true);
    let resizeT;
    this.onResize = () => { clearTimeout(resizeT); resizeT = setTimeout(() => this.go(this.i, null, true), 250); };
    window.addEventListener("keydown", this.onKey);
    document.addEventListener("visibilitychange", this.onVis);
    window.addEventListener("resize", this.onResize);
    this.bindPointer();
  }

  bindPointer() {
    let down = null;
    let holdTimer;
    this.stage.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button, a, input, select")) return;
      const onBody = this.current?.world?.hit(e.clientX, e.clientY);
      down = { x: e.clientX, y: e.clientY, t: performance.now(), onBody };
      if (onBody) this.hold(true);
      else holdTimer = setTimeout(() => this.hold(true), 220);
    });
    const up = (e) => {
      clearTimeout(holdTimer);
      if (!down) return;
      const d = down;
      down = null;
      this.hold(false);
      if (d.onBody) return;
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      const dt = performance.now() - d.t;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) return dx < 0 ? this.next(e) : this.prev(e);
      if (Math.hypot(dx, dy) < 10 && dt < 260) {
        const r = this.stage.getBoundingClientRect();
        (e.clientX - r.left < r.width * 0.3 ? this.prev(e) : this.next(e));
      }
    };
    this.stage.addEventListener("pointerup", up);
    this.stage.addEventListener("pointercancel", () => { clearTimeout(holdTimer); down = null; this.hold(false); });
  }

  hold(on) {
    this.held = on;
    this.applyPause();
  }

  setPaused(p) {
    this.paused = p;
    this.pauseBtn.textContent = p ? "▶" : "❚❚";
    this.pauseBtn.setAttribute("aria-label", p ? "Play" : "Pause");
    this.applyPause();
  }

  applyPause() {
    const stop = this.paused || this.held;
    if (this.timer) stop ? this.timer.pause() : this.timer.resume();
  }

  next(e) { if (this.i < this.slides.length - 1) this.go(this.i + 1, e); }
  prev(e) { if (this.i > 0) this.go(this.i - 1, e); else this.go(0, e); }

  go(i, evt, instant = false) {
    const slide = this.slides[i];
    if (!slide) return;
    // Finish any transition still running (fast tapping) so slides never pile up.
    this.transition?.progress(1);
    const prev = this.current;
    this.i = i;
    this.timer?.kill();

    const el = document.createElement("section");
    el.className = `slide slide-${slide.id}`;
    el.style.setProperty("--bg", slide.theme.bg);
    el.style.setProperty("--fg", slide.theme.fg);
    el.style.setProperty("--accent", slide.theme.accent);
    this.stage.appendChild(el);
    document.documentElement.style.setProperty("--glow", slide.theme.bg);
    this.storyEl.style.color = slide.theme.fg; // progress bars + buttons follow the slide

    const instance = { el, ...(slide.build(el, this.ctx) || {}) };
    this.current = instance;

    // reveal: circle wipe from the tap point (or the centre)
    const r = this.stage.getBoundingClientRect();
    const ox = evt?.clientX != null ? evt.clientX - r.left : r.width / 2;
    const oy = evt?.clientY != null ? evt.clientY - r.top : r.height / 2;
    const teardown = () => {
      if (!prev) return;
      prev.tl?.kill();
      prev.world?.destroy();
      prev.el.remove();
    };
    if (prev && !instant) {
      // transform + opacity only, so the transition stays on the GPU compositor
      this.transition = gsap.timeline({ onComplete: () => { teardown(); this.transition = null; } })
        .fromTo(el, { scale: 0.6, opacity: 0, transformOrigin: `${ox}px ${oy}px` }, { scale: 1, opacity: 1, duration: 0.55, ease: "expo.out", clearProps: "transform,opacity,transformOrigin" }, 0)
        .to(prev.el, { scale: 1.06, opacity: 0, duration: 0.4, ease: "power2.in" }, 0);
    } else teardown();

    // progress bars
    this.fills.forEach((f, k) => gsap.set(f, { scaleX: k < i ? 1 : 0 }));
    if (Number.isFinite(slide.duration)) {
      this.timer = gsap.to(this.fills[i], { scaleX: 1, duration: slide.duration, ease: "none", onComplete: () => this.next() });
      this.applyPause();
    } else {
      gsap.set(this.fills[i], { scaleX: 1 });
      this.timer = null;
    }
  }

  start() {
    gsap.from(this.storyEl, { scale: 0.9, opacity: 0, duration: 0.6, ease: "back.out(1.6)" });
    this.go(0);
  }

  destroy() {
    this.timer?.kill();
    this.current?.tl?.kill();
    this.current?.world?.destroy();
    window.removeEventListener("keydown", this.onKey);
    document.removeEventListener("visibilitychange", this.onVis);
    window.removeEventListener("resize", this.onResize);
    this.root.innerHTML = "";
  }
}
