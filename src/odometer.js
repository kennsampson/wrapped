// Rolling-digit odometer (grown out of the original prototype in main.js).
import { gsap } from "gsap";

const STRIP = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0]; // extra 0 for a seamless 9 → 0 roll

export function createOdometer(target, { separator = true } = {}) {
  const root = document.createElement("div");
  root.className = "odometer";
  const digitCount = String(Math.max(0, Math.round(target))).length;

  const columns = [];
  for (let i = 0; i < digitCount; i++) {
    const fromRight = digitCount - i;
    if (separator && i > 0 && fromRight % 3 === 0) {
      const sep = document.createElement("span");
      sep.className = "odometer-sep";
      sep.textContent = ",";
      root.appendChild(sep);
    }
    const win = document.createElement("div");
    win.className = "digit-window";
    const col = document.createElement("div");
    col.className = "digit-column";
    col.innerHTML = STRIP.map((d) => `<span>${d}</span>`).join("");
    win.appendChild(col);
    root.appendChild(win);
    columns.push(col);
  }

  function render(value) {
    columns.forEach((col, i) => {
      const place = 10 ** (digitCount - 1 - i);
      const digit = Math.floor(value / place) % 10;
      const roll = Math.max(0, (value % place) - (place - 1));
      gsap.set(col, { yPercent: -(digit + roll) * (100 / STRIP.length) });
    });
  }
  render(0);

  const state = { value: 0 };
  return {
    el: root,
    /** Returns a tween you can drop into a timeline. */
    tween(duration = 2.6, ease = "power3.inOut") {
      return gsap.to(state, { value: target, duration, ease, onUpdate: () => render(state.value) });
    },
  };
}
