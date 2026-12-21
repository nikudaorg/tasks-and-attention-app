import { useLayoutEffect, useState, useSyncExternalStore, type RefObject } from 'react';
import { z } from 'zod';
import type { BoardItem } from '../domain/index.ts';

/** What part of the board is in view: the world point at the middle of the screen, and how big things are drawn. */
const cameraSchema = z.object({ cx: z.number(), cy: z.number(), zoom: z.number().positive() });
export type Camera = z.infer<typeof cameraSchema>;

export type Point = { readonly x: number; readonly y: number };
export type Size = { readonly width: number; readonly height: number };
export type Rect = { readonly x: number; readonly y: number; readonly w: number; readonly h: number };

export const ZOOM_MIN = 0.1;
export const ZOOM_MAX = 4;
export const clampZoom = (zoom: number): number => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom));

/** A value this device saved earlier. Anything unreadable counts as not saved, since the app wrote it and can write it again. */
export const storedJson = <T>(key: string, schema: z.ZodType<T>) => {
  const stored = localStorage.getItem(key);
  if (stored === null) return { kind: 'notFound' } as const;
  const parsed = z
    .string()
    .transform((text, ctx) => {
      try {
        return JSON.parse(text) as unknown;
      } catch {
        ctx.addIssue({ code: 'custom', message: 'Not JSON.' });
        return z.NEVER;
      }
    })
    .pipe(schema)
    .safeParse(stored);
  return parsed.success ? ({ kind: 'found', value: parsed.data } as const) : ({ kind: 'notFound' } as const);
};

const CAMERA_KEY = 'todo-app.board.camera';
const START: Camera = { cx: 400, cy: 250, zoom: 1 };

const loadCamera = (): Camera => {
  const parsed = storedJson(CAMERA_KEY, cameraSchema);
  return parsed.kind === 'found' ? parsed.value : START;
};

/**
 * Where the board was last looked at. Each device keeps its own, so a phone and a desktop
 * don't pull each other's view around, and it survives a reload.
 */
const createCameraStore = () => {
  let camera = loadCamera();
  const listeners = new Set<() => void>();
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  return {
    get: (): Camera => camera,
    set: (next: Camera) => {
      camera = { ...next, zoom: clampZoom(next.zoom) };
      listeners.forEach((l) => l());
      if (saveTimer !== null) clearTimeout(saveTimer);
      saveTimer = setTimeout(() => localStorage.setItem(CAMERA_KEY, JSON.stringify(camera)), 250);
    },
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};

export const cameraStore = createCameraStore();

export const useCamera = (): Camera => useSyncExternalStore(cameraStore.subscribe, cameraStore.get);

/** Screen position (relative to the viewport's corner) of a world point. */
export const toScreen = (camera: Camera, size: Size, p: Point): Point => ({
  x: (p.x - camera.cx) * camera.zoom + size.width / 2,
  y: (p.y - camera.cy) * camera.zoom + size.height / 2,
});

export const toWorld = (camera: Camera, size: Size, p: Point): Point => ({
  x: (p.x - size.width / 2) / camera.zoom + camera.cx,
  y: (p.y - size.height / 2) / camera.zoom + camera.cy,
});

/** Zooms by `factor` keeping the world point under `at` (screen) where it is. */
export const zoomAt = (camera: Camera, size: Size, at: Point, factor: number): Camera => {
  const zoom = clampZoom(camera.zoom * factor);
  const fixed = toWorld(camera, size, at);
  return { zoom, cx: fixed.x - (at.x - size.width / 2) / zoom, cy: fixed.y - (at.y - size.height / 2) / zoom };
};

/** The same view as `camera` shows on a screen of `full` size, shrunk to fit `size`. */
export const scaledTo = (camera: Camera, full: Size, size: Size): Camera => ({
  ...camera,
  zoom: camera.zoom * Math.min(size.width / full.width, size.height / full.height),
});

/**
 * Where a card goes when it is held at `pointer`: hanging from the pointer by the middle of its top edge,
 * so the title is just under it. Placing a task and dropping one dragged from a list both use this.
 */
export const cardAround = (pointer: Point, w: number): Point => ({ x: Math.round(pointer.x - w / 2), y: Math.round(pointer.y - 20) });

/** Text has no stored size, so its box is estimated from its lines. */
export const TEXT_PX = { s: 16, m: 24, l: 40 } as const;

export const itemBounds = (item: BoardItem): Rect => {
  switch (item.kind) {
    case 'card':
      return { x: item.x, y: item.y, w: item.w, h: item.h };
    case 'text': {
      const lines = item.text.split('\n');
      const px = TEXT_PX[item.size];
      return { x: item.x, y: item.y, w: Math.max(...lines.map((l) => l.length)) * px * 0.55, h: lines.length * px * 1.3 };
    }
    case 'shape':
      return { x: item.x + Math.min(0, item.w), y: item.y + Math.min(0, item.h), w: Math.abs(item.w), h: Math.abs(item.h) };
    case 'stroke': {
      const xs = item.points.filter((_, i) => i % 2 === 0);
      const ys = item.points.filter((_, i) => i % 2 === 1);
      const [minX, minY] = [Math.min(...xs), Math.min(...ys)];
      return { x: item.x + minX, y: item.y + minY, w: Math.max(...xs) - minX, h: Math.max(...ys) - minY };
    }
  }
};

/** The camera that shows every item, with some room around. `null`: the board is empty. */
export const fitting = (items: readonly BoardItem[], size: Size): Camera | null => {
  if (items.length === 0) return null;
  const boxes = items.map(itemBounds);
  const left = Math.min(...boxes.map((b) => b.x));
  const top = Math.min(...boxes.map((b) => b.y));
  const right = Math.max(...boxes.map((b) => b.x + b.w));
  const bottom = Math.max(...boxes.map((b) => b.y + b.h));
  const pad = 80;
  const zoom = clampZoom(Math.min(1, (size.width - pad * 2) / Math.max(right - left, 1), (size.height - pad * 2) / Math.max(bottom - top, 1)));
  return { cx: (left + right) / 2, cy: (top + bottom) / 2, zoom };
};

/** A smooth path through the points: straight to the first midpoint, then curves through each point to the next midpoint. */
export const strokePath = (points: readonly number[]): string => {
  const at = (i: number): Point => ({ x: points[i * 2] as number, y: points[i * 2 + 1] as number });
  const count = points.length / 2;
  const first = at(0);
  if (count === 1) return `M ${first.x} ${first.y} l 0.01 0`;
  let d = `M ${first.x} ${first.y}`;
  for (let i = 1; i < count - 1; i++) {
    const p = at(i);
    const n = at(i + 1);
    d += ` Q ${p.x} ${p.y} ${(p.x + n.x) / 2} ${(p.y + n.y) / 2}`;
  }
  const last = at(count - 1);
  return `${d} L ${last.x} ${last.y}`;
};

/** The element's size on screen, kept up to date. */
export const useSize = (ref: RefObject<HTMLElement | null>): Size => {
  const [size, setSize] = useState<Size>({ width: window.innerWidth, height: window.innerHeight });
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const observer = new ResizeObserver(() => setSize({ width: el.clientWidth, height: el.clientHeight }));
    observer.observe(el);
    setSize({ width: el.clientWidth, height: el.clientHeight });
    return () => observer.disconnect();
  }, [ref]);
  return size;
};
