"use client";

import { useEffect, useRef } from "react";
import type { ColonyEngine, StagePlan } from "@/lib/colony/engine";
import type { Formation, FormationName } from "@/lib/colony/formations";
import { colonyStore } from "@/lib/colony/store";

// The most ants one stage may ask for.
const STAGE_MAX = 1 << 14;

interface Box {
  id: string;
  formation: FormationName;
  pageX: number;
  pageY: number;
  w: number;
  h: number;
}

const shown = (b: Box) => b.w >= 4 && b.h >= 4;

// The canvas scrolls with the page instead of sitting fixed over it. The browser
// scrolls natively, off the main thread, so a fixed canvas redrawn every frame
// would trail the page. It covers the viewport plus this share of it above and
// below, and moves along each frame.
const OVERSCAN = 0.3;
const canvasHeight = (vh: number) => vh + Math.round(vh * OVERSCAN) * 2;
// A stage turns on just outside that window, and stays on a little longer, so
// scrolling back and forth does not rebuild the colony on the boundary.
const ENTER = 0.15;
const EXIT = 0.27;

const inBand = (box: Box, scrollY: number, vh: number, pad: number) => {
  const canvasTop = Math.max(0, scrollY - vh * OVERSCAN);
  const canvasBottom = canvasTop + canvasHeight(vh);
  const top = canvasTop - vh * pad;
  const bottom = canvasBottom + vh * pad;
  return shown(box) && box.pageY + box.h > top && box.pageY < bottom;
};

const pickNear = (list: Box[], scrollY: number, vh: number, prev: Set<string>) => {
  const next = new Set<string>();
  for (const box of list) {
    if (inBand(box, scrollY, vh, prev.has(box.id) ? EXIT : ENTER)) next.add(box.id);
  }
  return next;
};

// Owns the colony's canvas. Every stage on the page gets its own ants, and they
// stay there. Only stages near the viewport are simulated; the rest wait until
// the reader reaches them.
export function ColonyCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let disposed = false;
    let raf = 0;
    let engine: ColonyEngine | null = null;
    const off: (() => void)[] = [];

    try {
      if (localStorage.getItem("gn-colony") === "0") colonyStore.enabled = false;
    } catch {}

    (async () => {
      const [{ ColonyEngine, MAX_STAGES, supportsColony }, { buildFormation }] = await Promise.all([
        import("@/lib/colony/engine"),
        import("@/lib/colony/formations"),
      ]);
      if (disposed) return;
      if (!supportsColony()) {
        colonyStore.setStatus("unsupported");
        return;
      }

      const small = matchMedia("(max-width: 767px)").matches;
      const reducedQuery = matchMedia("(prefers-reduced-motion: reduce)");
      const cores = navigator.hardwareConcurrency || 8;
      const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
      const cap = cores <= 4 || mem <= 4 ? 1 : 1.5;
      let dpr = Math.min(window.devicePixelRatio || 1, cap);

      const cache = new Map<string, Formation>();
      const formationFor = (name: FormationName, w: number, h: number) => {
        const key = `${name}|${Math.round(w)}x${Math.round(h)}`;
        let f = cache.get(key);
        if (!f) {
          if (cache.size >= 40) cache.clear();
          f = buildFormation(name, { w, h, n: STAGE_MAX, mobile: small });
          cache.set(key, f);
        }
        return f;
      };

      // Page boxes, refreshed when the layout changes. Scrolling derives the
      // viewport position from these instead of reading layout every frame.
      const measure = (): Box[] => {
        const scrollX = window.scrollX;
        const scrollY = window.scrollY;
        return [...colonyStore.stages.values()].slice(0, MAX_STAGES).map((s) => {
          const r = s.el.getBoundingClientRect();
          return { id: s.id, formation: s.formation, pageX: r.left + scrollX, pageY: r.top + scrollY, w: r.width, h: r.height };
        });
      };
      const plan = (list: Box[], active: Set<string>): StagePlan[] =>
        list.flatMap((s, slot) => (active.has(s.id) ? [{ slot, formation: formationFor(s.formation, s.w, s.h) }] : []));
      // Enough ants for whichever stages can share the canvas window, and no spare grid beyond that.
      const peak = (list: Box[]) => {
        const span = canvasHeight(window.innerHeight);
        let most = 0;
        for (const s of list) {
          let sum = 0;
          const top = s.pageY - span;
          const bottom = s.pageY + s.h + span;
          for (const o of list) {
            if (!shown(o) || o.pageY + o.h <= top || o.pageY >= bottom) continue;
            sum += formationFor(o.formation, o.w, o.h).used;
          }
          most = Math.max(most, sum);
        }
        return Math.max(4096, most);
      };

      let view = measure();
      let pageW = document.documentElement.clientWidth;
      let near = pickNear(view, window.scrollY, window.innerHeight, new Set());
      try {
        engine = new ColonyEngine(canvas, { count: peak(view), dpr, calm: false });
      } catch (e) {
        console.warn("[colony] disabled:", e);
        colonyStore.setStatus("unsupported");
        return;
      }
      const eng = engine;
      eng.resize(document.documentElement.clientWidth, canvasHeight(window.innerHeight), dpr);
      const layout = (list: Box[], active: Set<string>) => {
        const counts = eng.setStages(plan(list, active));
        colonyStore.setCounts(new Map(list.map((s, slot) => [s.id, counts.get(slot) ?? 0])));
      };

      // Resting = reduced motion, or the visitor parked the colony: ants hold still.
      const isCalm = () => reducedQuery.matches || !colonyStore.enabled;
      let calm = isCalm();
      eng.setCalm(calm);
      const syncCalm = () => {
        const next = isCalm();
        if (next !== calm) {
          calm = next;
          eng.setCalm(calm);
        }
      };
      reducedQuery.addEventListener("change", syncCalm);
      const unsubscribe = colonyStore.subscribe(syncCalm);

      const mouse = { x: -9999, y: -9999, on: false };
      const onMove = (e: PointerEvent) => {
        mouse.x = e.clientX;
        mouse.y = e.clientY;
        mouse.on = true;
      };
      const onLeave = () => (mouse.on = false);
      const onDown = (e: PointerEvent) => {
        if (e.button !== 0 || calm) return;
        // Parking the colony is a click too. A kick here would throw the ants,
        // and the parked sim would then freeze them wherever they landed.
        if (e.target instanceof Element && e.target.closest("button, a, input, textarea, select, label")) return;
        eng.kick(e.clientX, e.clientY + window.scrollY, 5);
      };
      window.addEventListener("pointermove", onMove, { passive: true });
      window.addEventListener("pointerdown", onDown, { passive: true });
      document.documentElement.addEventListener("pointerleave", onLeave);
      off.push(() => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerdown", onDown);
        document.documentElement.removeEventListener("pointerleave", onLeave);
        reducedQuery.removeEventListener("change", syncCalm);
        unsubscribe();
      });

      // If the first moments run slow: drop resolution, then the shadow pass, then density.
      const samples: number[] = [];
      let qualityStep = 0;
      const judge = (dt: number) => {
        if (qualityStep > 2) return;
        samples.push(dt);
        if (samples.length < 45) return;
        const sorted = [...samples].sort((a, b) => a - b);
        const median = sorted[sorted.length >> 1];
        samples.length = 0;
        if (median < 0.02) {
          qualityStep = 3;
          return;
        }
        if (qualityStep === 0 && dpr > 1) {
          dpr = 1;
          eng.resize(document.documentElement.clientWidth, canvasHeight(window.innerHeight), dpr);
          qualityStep = 1;
        } else if (qualityStep < 2) {
          eng.setShadows(false);
          qualityStep = 2;
        } else {
          eng.setDensity(0.5);
          qualityStep = 3;
        }
      };

      // Stages near the viewport start formed. The others fill in as they approach.
      layout(view, near);
      colonyStore.setStatus("running");

      const sizeKeyOf = (list: Box[]) => list.map((s) => `${Math.round(s.w)}x${Math.round(s.h)}`).join("|");
      const stageKeyOf = () =>
        [...colonyStore.stages.values()]
          .slice(0, MAX_STAGES)
          .map((s) => `${s.id}:${s.formation}`)
          .join("|");
      let stageKey = stageKeyOf();
      let sizeKey = sizeKeyOf(view);
      let activeKey = [...near].join("|");
      let dirty = false;
      let pendingSize = "";
      let pendingAt = 0;
      let canvasTop = 0;
      let last = performance.now();

      const refresh = () => {
        dirty = true;
      };
      const ro = new ResizeObserver(refresh);
      ro.observe(document.documentElement);
      for (const s of colonyStore.stages.values()) ro.observe(s.el);
      window.addEventListener("resize", refresh);
      off.push(() => {
        ro.disconnect();
        window.removeEventListener("resize", refresh);
      });

      const loop = (now: number) => {
        raf = requestAnimationFrame(loop);
        const dt = (now - last) / 1000;
        last = now;
        if (document.hidden) return;
        if (dt < 0.25) judge(dt);

        const key = stageKeyOf();
        if (key !== stageKey) {
          stageKey = key;
          for (const s of colonyStore.stages.values()) ro.observe(s.el);
          view = measure();
          pageW = document.documentElement.clientWidth;
          dirty = false;
          sizeKey = sizeKeyOf(view);
          pendingSize = "";
          activeKey = "";
        } else if (dirty) {
          view = measure();
          pageW = document.documentElement.clientWidth;
          dirty = false;
          const nextSize = sizeKeyOf(view);
          if (nextSize !== sizeKey) {
            if (nextSize !== pendingSize) {
              pendingSize = nextSize;
              pendingAt = now;
            }
          } else {
            pendingSize = "";
          }
        }
        if (pendingSize && now - pendingAt > 150) {
          sizeKey = pendingSize;
          pendingSize = "";
          activeKey = "";
        }

        const scrollY = window.scrollY;
        const vh = window.innerHeight;
        near = pickNear(view, scrollY, vh, near);
        const nextActive = [...near].join("|");
        if (nextActive !== activeKey) {
          activeKey = nextActive;
          sizeKey = sizeKeyOf(view);
          pendingSize = "";
          layout(view, near);
        }

        const top = Math.max(0, Math.round(scrollY) - Math.round(vh * OVERSCAN));
        if (top !== canvasTop) {
          canvas.style.transform = `translate3d(0, ${top}px, 0)`;
          canvasTop = top;
        }
        eng.frame({
          dt,
          scrollY,
          top,
          width: pageW,
          height: canvasHeight(vh),
          mouse,
          stages: view.map((s) => (near.has(s.id) ? { x: s.pageX + s.w / 2, y: s.pageY + s.h / 2 } : null)),
        });
      };
      raf = requestAnimationFrame(loop);
    })();

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      off.forEach((f) => f());
      engine?.dispose();
      colonyStore.setStatus("idle");
    };
  }, []);

  // The parent spans the whole page, so this box does too; it clips the canvas at the page's end.
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-40 overflow-hidden">
      <canvas ref={canvasRef} className="colony-canvas absolute left-0 top-0" />
    </div>
  );
}
