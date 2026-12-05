// Matter.js world whose bodies drive absolutely-positioned DOM elements.
// DOM (not canvas) keeps text crisp and lets us style bodies with CSS.
import Matter from "matter-js";
import { gsap } from "gsap";

const { Engine, Bodies, Body, Composite, Mouse, MouseConstraint, Query } = Matter;

export function createWorld(container, { gravity = 1, wallThickness = 400 } = {}) {
  const engine = Engine.create({ enableSleeping: false });
  engine.gravity.y = gravity;
  const W = container.clientWidth;
  const H = container.clientHeight;
  const t = wallThickness;
  const wall = { isStatic: true, restitution: 0.4, friction: 0.3 };
  const walls = [
    Bodies.rectangle(W / 2, H + t / 2, W + t * 2, t, wall),
    Bodies.rectangle(-t / 2, H / 2 - 1500, t, H + 3000, wall),
    Bodies.rectangle(W + t / 2, H / 2 - 1500, t, H + 3000, wall),
  ];
  Composite.add(engine.world, walls);

  const layer = document.createElement("div");
  layer.className = "physics-layer";
  container.appendChild(layer);

  const mouse = Mouse.create(layer);
  // Matter grabs wheel events; we don't need them.
  layer.removeEventListener("wheel", mouse.mousewheel);
  layer.removeEventListener("mousewheel", mouse.mousewheel);
  layer.removeEventListener("DOMMouseScroll", mouse.mousewheel);
  const mc = MouseConstraint.create(engine, { mouse, constraint: { stiffness: 0.18, damping: 0.08, render: { visible: false } } });
  Composite.add(engine.world, mc);

  const items = [];

  function sync() {
    for (const it of items) {
      const { x, y } = it.body.position;
      it.el.style.transform = `translate3d(${x - it.w / 2}px, ${y - it.h / 2}px, 0)${it.upright ? "" : ` rotate(${it.body.angle}rad)`}`;
    }
  }

  const tick = (time, delta) => {
    Engine.update(engine, Math.min(delta, 32));
    sync();
  };
  gsap.ticker.add(tick);

  /** Add a DOM element as a box (w×h) or circle (r) body. `upright` keeps the element unrotated (readable labels on circles). */
  function add(el, { x, y, w, h, r, angle = 0, velocity, upright = false, ...opts }) {
    const body = r
      ? Bodies.circle(x, y, r, { restitution: 0.55, friction: 0.08, frictionAir: 0.008, density: 0.002, ...opts })
      : Bodies.rectangle(x, y, w, h, { restitution: 0.35, friction: 0.2, frictionAir: 0.01, chamfer: { radius: Math.min(w, h) * 0.08 }, density: 0.002, ...opts });
    const bw = r ? r * 2 : w;
    const bh = r ? r * 2 : h;
    Body.setAngle(body, angle);
    if (velocity) Body.setVelocity(body, velocity);
    el.classList.add("body");
    el.style.width = `${bw}px`;
    el.style.height = `${bh}px`;
    layer.appendChild(el);
    Composite.add(engine.world, body);
    const item = { el, body, w: bw, h: bh, upright };
    items.push(item);
    sync();
    return item;
  }

  return {
    engine,
    width: W,
    height: H,
    items,
    add,
    /** Is there a body under this client point? (so taps on bodies don't navigate) */
    hit(clientX, clientY) {
      const r = layer.getBoundingClientRect();
      return Query.point(items.map((i) => i.body), { x: clientX - r.left, y: clientY - r.top }).length > 0;
    },
    /** Push everything with a random impulse. */
    shake(power = 0.05) {
      for (const it of items) {
        Body.applyForce(it.body, it.body.position, { x: (Math.random() - 0.5) * power * it.body.mass, y: -power * it.body.mass * (0.6 + Math.random()) });
      }
    },
    setGravity(g) { engine.gravity.y = g; },
    destroy() {
      gsap.ticker.remove(tick);
      Mouse.clearSourceEvents(mouse);
      Composite.clear(engine.world, false);
      Engine.clear(engine);
      layer.remove();
    },
  };
}
