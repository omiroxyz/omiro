"use client";

import { useEffect, useRef } from "react";

/*
 * The art of the site: voice waves drawn in coarse dots. Left of a moving edge they are readable waves, past it they break up into
 * noise, which is what sealing does to a message. Drawn cell by cell into a small bitmap that CSS scales up, so one frame costs a few
 * thousand pixels whatever the screen. The pointer pushes the waves near it. It pauses off screen and in hidden tabs, and with reduced
 * motion it draws one still frame. Without scripts the card keeps its flat background.
 */

type Tone = "violet" | "dark" | "dim";
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((n) => (n + 0.5) / 16);
/** Colour steps from quiet to loud; alpha in the last place. */
const RAMP: Record<Tone, number[][]> = {
  violet: [[140, 108, 255, 150], [166, 140, 255, 190], [196, 178, 255, 215], [232, 224, 255, 235]],
  dark: [[58, 38, 128, 255], [109, 69, 255, 255], [255, 92, 122, 255], [255, 158, 74, 255]],
  dim: [[34, 26, 66, 255], [62, 44, 132, 255], [109, 69, 255, 255], [196, 104, 190, 255]],
};
const hash = (x: number, y: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export function Dither({ tone, cell = 5, edge = 0.62, floor = 0.5, className = "" }: { tone: Tone; cell?: number; edge?: number; floor?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const box = canvas?.parentElement;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !box || !ctx) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const ramp = RAMP[tone];
    let w = 0;
    let h = 0;
    let img: ImageData | null = null;
    let frame = 0;
    let seen = false;
    let last = 0;
    // Pointer in cells, its strength, and where it is heading.
    const p = { x: -99, y: 0, s: 0, tx: -99, ty: 0, ts: 0 };

    const size = () => {
      const r = box.getBoundingClientRect();
      w = Math.max(1, Math.ceil(r.width / cell));
      h = Math.max(1, Math.ceil(r.height / cell));
      canvas.width = w;
      canvas.height = h;
      img = ctx.createImageData(w, h);
    };
    const draw = (t: number) => {
      if (!img) return;
      const d = img.data;
      const waves = [0, 1, 2, 3].map((k) => ({ y: h * (floor + 0.13 * k), a: h * (0.1 + 0.035 * ((k * 7) % 3)), f: 0.021 + 0.009 * k, v: 0.55 + 0.17 * k, o: k * 2.1 }));
      const reach = Math.max(12, w * 0.09);
      for (let x = 0; x < w; x++) {
        const u = x / w;
        const past = Math.max(0, Math.min(1, (u - edge + 0.06 * Math.sin(t * 0.4)) * 4));
        const loud = 0.55 + 0.45 * Math.sin(x * 0.045 - t * 0.9) * Math.sin(x * 0.013 + t * 0.35);
        const near = p.s * Math.exp(-(((x - p.x) / reach) ** 2));
        const ys = waves.map((g) => g.y + Math.sin(x * g.f + t * g.v + g.o) * g.a * loud + Math.sin(x * g.f * 5.3 - t * g.v * 2.6) * g.a * 0.35 * loud - near * (g.y - p.y) * 0.55 + near * Math.sin(x * 0.5 + t * 9) * 3);
        for (let y = 0; y < h; y++) {
          let v = 0;
          for (let k = 0; k < 4; k++) {
            const q = (y - ys[k]) / (2.2 + 5 * loud + near * 7);
            v += Math.exp(-q * q) * (0.85 - 0.12 * k);
          }
          if (past > 0) v = v * (1 - past) + past * hash(x + Math.floor(t * 7), y) * Math.min(1, v * 1.5 + 0.12 * (y / h));
          v += near * 0.28 * Math.exp(-(((y - p.y) / reach) ** 2));
          const i = (y * w + x) * 4;
          const lit = v * 1.25 - BAYER[(y & 3) * 4 + (x & 3)] * 0.9;
          if (lit <= 0.02) {
            d[i + 3] = 0;
            continue;
          }
          const c = ramp[Math.min(3, Math.floor(lit * 4))];
          d[i] = c[0];
          d[i + 1] = c[1];
          d[i + 2] = c[2];
          d[i + 3] = c[3];
        }
      }
      ctx.putImageData(img, 0, 0);
    };
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop);
      if (now - last < 24) return;
      last = now;
      p.x += (p.tx - p.x) * 0.24;
      p.y += (p.ty - p.y) * 0.24;
      p.s += (p.ts - p.s) * 0.14;
      draw(now / 1000);
    };
    const run = () => {
      cancelAnimationFrame(frame);
      if (still) draw(4);
      else if (seen && !document.hidden) frame = requestAnimationFrame(loop);
    };
    const move = (e: PointerEvent) => {
      const r = box.getBoundingClientRect();
      p.tx = (e.clientX - r.left) / cell;
      p.ty = (e.clientY - r.top) / cell;
      if (p.s < 0.03) {
        p.x = p.tx;
        p.y = p.ty;
      }
      p.ts = 1;
    };
    const leave = () => void (p.ts = 0);
    size();
    draw(4);
    const io = new IntersectionObserver(([e]) => {
      seen = e.isIntersecting;
      run();
    });
    const ro = new ResizeObserver(() => {
      size();
      draw(last / 1000 || 4);
    });
    io.observe(box);
    ro.observe(box);
    document.addEventListener("visibilitychange", run);
    if (!still) {
      box.addEventListener("pointermove", move, { passive: true });
      box.addEventListener("pointerleave", leave);
    }
    return () => {
      cancelAnimationFrame(frame);
      io.disconnect();
      ro.disconnect();
      document.removeEventListener("visibilitychange", run);
      box.removeEventListener("pointermove", move);
      box.removeEventListener("pointerleave", leave);
    };
  }, [tone, cell, edge, floor]);
  return <canvas ref={ref} className={`dither ${className}`} aria-hidden="true" data-tone={tone} />;
}
