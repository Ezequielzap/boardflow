import { BoardElement, ThemeMode } from '../models/board.model';

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

const imageCache = new Map<string, HTMLImageElement>();

export function getCachedImage(
  src: string,
  onLoad?: () => void,
): HTMLImageElement | null {
  const existing = imageCache.get(src);
  if (existing) {
    return existing.complete && existing.naturalWidth > 0 ? existing : null;
  }
  const img = new Image();
  img.onload = () => onLoad?.();
  img.src = src;
  imageCache.set(src, img);
  return img.complete && img.naturalWidth > 0 ? img : null;
}

export function resolveCanvasBackground(
  canvasBg: string | null | undefined,
  theme: ThemeMode,
): string {
  if (canvasBg) return canvasBg;
  return theme === 'dark' ? '#0f1520' : '#ffffff';
}

export function resolveInkColor(color: string, theme: ThemeMode): string {
  if (color === 'auto') {
    return theme === 'dark' ? '#ffffff' : '#000000';
  }
  return color;
}

export function drawElement(
  ctx: CanvasRenderingContext2D,
  el: BoardElement,
  theme: ThemeMode,
  onImageLoad?: () => void,
): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (el.type === 'eraser') {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = 'rgba(0,0,0,1)';
    ctx.fillStyle = 'rgba(0,0,0,1)';
    ctx.lineWidth = el.strokeWidth || 16;
    drawSmoothPath(ctx, el.points ?? [], el.strokeWidth || 16);
    ctx.restore();
    return;
  }

  ctx.strokeStyle = resolveInkColor(el.color, theme);
  ctx.fillStyle = resolveInkColor(el.color, theme);
  ctx.lineWidth = el.strokeWidth || 3;

  switch (el.type) {
    case 'stroke': {
      drawSmoothPath(ctx, el.points ?? [], el.strokeWidth || 3);
      break;
    }

    case 'line': {
      ctx.beginPath();
      ctx.moveTo(el.x1 ?? 0, el.y1 ?? 0);
      ctx.lineTo(el.x2 ?? 0, el.y2 ?? 0);
      ctx.stroke();
      break;
    }

    case 'arrow': {
      const x1 = el.x1 ?? 0;
      const y1 = el.y1 ?? 0;
      const x2 = el.x2 ?? 0;
      const y2 = el.y2 ?? 0;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      const angle = Math.atan2(y2 - y1, x2 - x1);
      const headLen = Math.max(12, Math.min(48, (el.strokeWidth || 3) * 3.5));
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(
        x2 - headLen * Math.cos(angle - Math.PI / 6),
        y2 - headLen * Math.sin(angle - Math.PI / 6),
      );
      ctx.moveTo(x2, y2);
      ctx.lineTo(
        x2 - headLen * Math.cos(angle + Math.PI / 6),
        y2 - headLen * Math.sin(angle + Math.PI / 6),
      );
      ctx.stroke();
      break;
    }

    case 'rect': {
      const x = el.x ?? 0;
      const y = el.y ?? 0;
      const w = el.width ?? 0;
      const h = el.height ?? 0;
      const nx = w < 0 ? x + w : x;
      const ny = h < 0 ? y + h : y;
      const nw = Math.abs(w);
      const nh = Math.abs(h);
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(nx, ny, nw, nh, 4);
      } else {
        ctx.rect(nx, ny, nw, nh);
      }
      if (el.fillColor) {
        ctx.fillStyle = resolveInkColor(el.fillColor, theme);
        ctx.fill();
      }
      ctx.stroke();
      if (el.text && el.text.trim()) {
        drawCenteredShapeText(ctx, el, theme, nx, ny, nw, nh, 16);
      }
      break;
    }

    case 'ellipse': {
      const x = el.x ?? 0;
      const y = el.y ?? 0;
      const w = el.width ?? 0;
      const h = el.height ?? 0;
      const nx = w < 0 ? x + w : x;
      const ny = h < 0 ? y + h : y;
      const nw = Math.abs(w);
      const nh = Math.abs(h);
      ctx.beginPath();
      ctx.ellipse(
        nx + nw / 2,
        ny + nh / 2,
        nw / 2,
        nh / 2,
        0,
        0,
        Math.PI * 2,
      );
      if (el.fillColor) {
        ctx.fillStyle = resolveInkColor(el.fillColor, theme);
        ctx.fill();
      }
      ctx.stroke();
      if (el.text && el.text.trim()) {
        drawCenteredShapeText(ctx, el, theme, nx, ny, nw, nh, nw * 0.14);
      }
      break;
    }

    case 'text': {
      const size = el.fontSize || 24;
      const family = el.fontFamily || 'Arial';
      const weight = el.fontBold ? '700' : '400';
      const style = el.fontItalic ? 'italic' : 'normal';
      ctx.font = `${style} ${weight} ${size}px "${family}", sans-serif`;
      ctx.textBaseline = 'top';
      const lines = (el.text || '').split('\n');
      const lineHeight = size * 1.28;
      const x = el.x ?? 0;
      const y = el.y ?? 0;

      if (el.textOpaque) {
        const maxW = Math.max(
          20,
          ...lines.map((line) => ctx.measureText(line).width),
        );
        const totalH = lines.length * lineHeight;
        const padX = 8;
        const padY = 4;
        ctx.fillStyle =
          el.textBgColor || (theme === 'dark' ? '#1e293b' : '#ffffff');
        ctx.fillRect(x - padX, y - padY, maxW + padX * 2, totalH + padY * 2);
      }

      const ink = resolveInkColor(el.color, theme);
      ctx.fillStyle = ink;
      ctx.strokeStyle = ink;

      lines.forEach((line, idx) => {
        const ly = y + idx * lineHeight;
        ctx.fillText(line, x, ly);
        if (el.fontUnderline && line.length > 0) {
          const lw = ctx.measureText(line).width;
          ctx.lineWidth = Math.max(1.5, size * 0.06);
          ctx.beginPath();
          ctx.moveTo(x, ly + size * 1.05);
          ctx.lineTo(x + lw, ly + size * 1.05);
          ctx.stroke();
        }
      });
      break;
    }

    case 'sticky': {
      const x = el.x ?? 0;
      const y = el.y ?? 0;
      const w = el.width ?? 190;
      const h = el.height ?? 160;
      const nx = w < 0 ? x + w : x;
      const ny = h < 0 ? y + h : y;
      const nw = Math.abs(w);
      const nh = Math.abs(h);

      ctx.shadowColor = 'rgba(0, 0, 0, 0.22)';
      ctx.shadowBlur = 14;
      ctx.shadowOffsetY = 6;
      ctx.fillStyle = el.fillColor || '#fef08a';
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(nx, ny, nw, nh, 8);
      } else {
        ctx.rect(nx, ny, nw, nh);
      }
      ctx.fill();

      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.14)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = 'rgba(15, 23, 42, 0.06)';
      ctx.fillRect(nx, ny, nw, 20);

      ctx.fillStyle = '#0f172a';
      const fontSize = el.fontSize || 16;
      ctx.font = `500 ${fontSize}px 'Segoe UI', system-ui, sans-serif`;
      ctx.textBaseline = 'top';
      const lines = wrapText(ctx, el.text || 'Nota...', Math.max(40, nw - 24));
      const lineHeight = fontSize * 1.35;
      lines.forEach((line, idx) => {
        if (ny + 28 + idx * lineHeight < ny + nh - 10) {
          ctx.fillText(line, nx + 12, ny + 28 + idx * lineHeight);
        }
      });
      break;
    }

    case 'image': {
      const x = el.x ?? 0;
      const y = el.y ?? 0;
      const w = el.width ?? 240;
      const h = el.height ?? 180;
      const nx = w < 0 ? x + w : x;
      const ny = h < 0 ? y + h : y;
      const nw = Math.abs(w);
      const nh = Math.abs(h);
      if (el.imageData) {
        const img = getCachedImage(el.imageData, onImageLoad);
        if (img) {
          ctx.drawImage(img, nx, ny, nw, nh);
        } else {
          ctx.fillStyle = 'rgba(148, 163, 184, 0.2)';
          ctx.fillRect(nx, ny, nw, nh);
        }
      }
      break;
    }
  }

  ctx.restore();
}

function pickContrastInk(hexOrColor: string): string {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hexOrColor.trim());
  if (!m) return '#ffffff';
  const r = parseInt(m[1], 16);
  const g = parseInt(m[2], 16);
  const b = parseInt(m[3], 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.58 ? '#0f172a' : '#ffffff';
}

function drawCenteredShapeText(
  ctx: CanvasRenderingContext2D,
  el: BoardElement,
  theme: ThemeMode,
  x: number,
  y: number,
  w: number,
  h: number,
  padX: number,
): void {
  const size = el.fontSize || 18;
  const family = el.fontFamily || 'Calibri';
  const weight = el.fontBold ? '700' : '500';
  const style = el.fontItalic ? 'italic' : 'normal';
  ctx.font = `${style} ${weight} ${size}px "${family}", 'Segoe UI', sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const ink = el.fillColor
    ? pickContrastInk(resolveInkColor(el.fillColor, theme))
    : resolveInkColor(el.color, theme);
  ctx.fillStyle = ink;
  ctx.strokeStyle = ink;

  const maxW = Math.max(24, w - padX * 2);
  const lines = wrapText(ctx, el.text || '', maxW);
  const lineHeight = size * 1.28;
  const totalH = lines.length * lineHeight;
  const startY = y + h / 2 - totalH / 2 + lineHeight / 2;
  const centerX = x + w / 2;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x + 4, y + 4, Math.max(0, w - 8), Math.max(0, h - 8));
  ctx.clip();

  lines.forEach((line, idx) => {
    const ly = startY + idx * lineHeight;
    ctx.fillText(line, centerX, ly);
    if (el.fontUnderline && line.length > 0) {
      const lw = ctx.measureText(line).width;
      ctx.lineWidth = Math.max(1.2, size * 0.06);
      ctx.beginPath();
      ctx.moveTo(centerX - lw / 2, ly + size * 0.48);
      ctx.lineTo(centerX + lw / 2, ly + size * 0.48);
      ctx.stroke();
    }
  });

  ctx.restore();
}

function drawSmoothPath(
  ctx: CanvasRenderingContext2D,
  pts: { x: number; y: number }[],
  strokeWidth: number,
): void {
  if (pts.length === 0) return;
  ctx.beginPath();
  if (pts.length === 1) {
    ctx.arc(pts[0].x, pts[0].y, strokeWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length - 1; i++) {
    const midX = (pts[i].x + pts[i + 1].x) / 2;
    const midY = (pts[i].y + pts[i + 1].y) / 2;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
  ctx.stroke();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const paragraphs = text.split('\n');
  const result: string[] = [];
  for (const para of paragraphs) {
    const words = para.split(' ');
    let current = '';
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && current) {
        result.push(current);
        current = word;
      } else {
        current = test;
      }
    }
    result.push(current);
  }
  return result;
}

export function getElementBounds(el: BoardElement): Bounds {
  switch (el.type) {
    case 'stroke':
    case 'eraser': {
      const pts = el.points ?? [];
      if (pts.length === 0) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
      let minX = pts[0].x;
      let minY = pts[0].y;
      let maxX = pts[0].x;
      let maxY = pts[0].y;
      for (const p of pts) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
      const pad = (el.strokeWidth || 3) / 2;
      return {
        minX: minX - pad,
        minY: minY - pad,
        maxX: maxX + pad,
        maxY: maxY + pad,
      };
    }
    case 'line':
    case 'arrow': {
      const x1 = el.x1 ?? 0;
      const y1 = el.y1 ?? 0;
      const x2 = el.x2 ?? 0;
      const y2 = el.y2 ?? 0;
      return {
        minX: Math.min(x1, x2),
        minY: Math.min(y1, y2),
        maxX: Math.max(x1, x2),
        maxY: Math.max(y1, y2),
      };
    }
    case 'rect':
    case 'ellipse':
    case 'sticky':
    case 'image': {
      const x = el.x ?? 0;
      const y = el.y ?? 0;
      const w = el.width ?? 0;
      const h = el.height ?? 0;
      return {
        minX: Math.min(x, x + w),
        minY: Math.min(y, y + h),
        maxX: Math.max(x, x + w),
        maxY: Math.max(y, y + h),
      };
    }
    case 'text': {
      const x = el.x ?? 0;
      const y = el.y ?? 0;
      const size = el.fontSize || 24;
      const lines = (el.text || '').split('\n');
      const longest = Math.max(1, ...lines.map((l) => l.length));
      return {
        minX: x,
        minY: y,
        maxX: x + longest * size * 0.6,
        maxY: y + lines.length * size * 1.28,
      };
    }
  }
}

export function rectsIntersect(a: Bounds, b: Bounds): boolean {
  return (
    a.minX <= b.maxX &&
    a.maxX >= b.minX &&
    a.minY <= b.maxY &&
    a.maxY >= b.minY
  );
}

export function hitTestElement(
  el: BoardElement,
  x: number,
  y: number,
  tolerance = 10,
): boolean {
  if (el.type === 'eraser') return false;

  switch (el.type) {
    case 'stroke': {
      const pts = el.points ?? [];
      const threshold = Math.max(tolerance, (el.strokeWidth || 3) + 6);
      for (let i = 0; i < pts.length; i++) {
        if (i === 0) {
          if (Math.hypot(x - pts[0].x, y - pts[0].y) <= threshold) return true;
        } else {
          if (
            distToSegment(x, y, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y) <=
            threshold
          ) {
            return true;
          }
        }
      }
      return false;
    }
    case 'line':
    case 'arrow': {
      const threshold = Math.max(tolerance, (el.strokeWidth || 3) + 6);
      return (
        distToSegment(
          x,
          y,
          el.x1 ?? 0,
          el.y1 ?? 0,
          el.x2 ?? 0,
          el.y2 ?? 0,
        ) <= threshold
      );
    }
    case 'ellipse': {
      const b = getElementBounds(el);
      const cx = (b.minX + b.maxX) / 2;
      const cy = (b.minY + b.maxY) / 2;
      const rx = Math.max(4, (b.maxX - b.minX) / 2 + tolerance);
      const ry = Math.max(4, (b.maxY - b.minY) / 2 + tolerance);
      const nx = (x - cx) / rx;
      const ny = (y - cy) / ry;
      return nx * nx + ny * ny <= 1;
    }
    case 'rect':
    case 'sticky':
    case 'text':
    case 'image': {
      const b = getElementBounds(el);
      return (
        x >= b.minX - tolerance &&
        x <= b.maxX + tolerance &&
        y >= b.minY - tolerance &&
        y <= b.maxY + tolerance
      );
    }
  }
}

function distToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function translateElement(
  el: BoardElement,
  dx: number,
  dy: number,
): BoardElement {
  if (el.type === 'stroke' || el.type === 'eraser') {
    return {
      ...el,
      points: (el.points ?? []).map((p) => ({ x: p.x + dx, y: p.y + dy })),
    };
  }
  if (el.type === 'line' || el.type === 'arrow') {
    return {
      ...el,
      x1: (el.x1 ?? 0) + dx,
      y1: (el.y1 ?? 0) + dy,
      x2: (el.x2 ?? 0) + dx,
      y2: (el.y2 ?? 0) + dy,
    };
  }
  return {
    ...el,
    x: (el.x ?? 0) + dx,
    y: (el.y ?? 0) + dy,
  };
}

export function getHandlePositions(
  b: Bounds,
  pad = 8,
): Record<ResizeHandle, { x: number; y: number }> {
  const x1 = b.minX - pad;
  const y1 = b.minY - pad;
  const x2 = b.maxX + pad;
  const y2 = b.maxY + pad;
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  return {
    nw: { x: x1, y: y1 },
    n: { x: mx, y: y1 },
    ne: { x: x2, y: y1 },
    e: { x: x2, y: my },
    se: { x: x2, y: y2 },
    s: { x: mx, y: y2 },
    sw: { x: x1, y: y2 },
    w: { x: x1, y: my },
  };
}

export function hitTestResizeHandle(
  el: BoardElement,
  worldX: number,
  worldY: number,
  zoom: number,
): ResizeHandle | null {
  const b = getElementBounds(el);
  const pad = 8 / zoom;
  const handles = getHandlePositions(b, pad);
  const radius = 10 / zoom;
  for (const key of Object.keys(handles) as ResizeHandle[]) {
    const h = handles[key];
    if (Math.hypot(worldX - h.x, worldY - h.y) <= radius) {
      return key;
    }
  }
  return null;
}

export function resizeElementToBounds(
  original: BoardElement,
  origBounds: Bounds,
  newBounds: Bounds,
): BoardElement {
  const minSize = 12;
  const oldW = Math.max(1, origBounds.maxX - origBounds.minX);
  const oldH = Math.max(1, origBounds.maxY - origBounds.minY);
  const targetW = Math.max(minSize, newBounds.maxX - newBounds.minX);
  const targetH = Math.max(minSize, newBounds.maxY - newBounds.minY);

  if (
    original.type === 'rect' ||
    original.type === 'ellipse' ||
    original.type === 'sticky' ||
    original.type === 'image'
  ) {
    return {
      ...original,
      x: newBounds.minX,
      y: newBounds.minY,
      width: targetW,
      height: targetH,
    };
  }

  if (original.type === 'line' || original.type === 'arrow') {
    const scaleX = targetW / oldW;
    const scaleY = targetH / oldH;
    return {
      ...original,
      x1: newBounds.minX + ((original.x1 ?? 0) - origBounds.minX) * scaleX,
      y1: newBounds.minY + ((original.y1 ?? 0) - origBounds.minY) * scaleY,
      x2: newBounds.minX + ((original.x2 ?? 0) - origBounds.minX) * scaleX,
      y2: newBounds.minY + ((original.y2 ?? 0) - origBounds.minY) * scaleY,
    };
  }

  if (original.type === 'stroke') {
    const scaleX = targetW / oldW;
    const scaleY = targetH / oldH;
    return {
      ...original,
      points: (original.points ?? []).map((p) => ({
        x: newBounds.minX + (p.x - origBounds.minX) * scaleX,
        y: newBounds.minY + (p.y - origBounds.minY) * scaleY,
      })),
    };
  }

  if (original.type === 'text') {
    const ratio = targetH / oldH;
    const nextFontSize = Math.min(
      150,
      Math.max(10, Math.round((original.fontSize || 24) * ratio)),
    );
    return {
      ...original,
      x: newBounds.minX,
      y: newBounds.minY,
      fontSize: nextFontSize,
    };
  }

  return original;
}

export function drawSelectionBox(
  ctx: CanvasRenderingContext2D,
  el: BoardElement,
  zoom: number,
  showHandles = true,
): void {
  const b = getElementBounds(el);
  const pad = 8 / zoom;
  const x = b.minX - pad;
  const y = b.minY - pad;
  const w = b.maxX - b.minX + pad * 2;
  const h = b.maxY - b.minY + pad * 2;

  ctx.save();
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 1.6 / zoom;
  ctx.setLineDash([6 / zoom, 4 / zoom]);
  ctx.strokeRect(x, y, w, h);

  if (showHandles) {
    ctx.setLineDash([]);
    ctx.fillStyle = '#ffffff';
    const hs = 8 / zoom;
    const handles = getHandlePositions(b, pad);
    for (const pos of Object.values(handles)) {
      ctx.fillRect(pos.x - hs / 2, pos.y - hs / 2, hs, hs);
      ctx.strokeRect(pos.x - hs / 2, pos.y - hs / 2, hs, hs);
    }
  }
  ctx.restore();
}

export function drawMarqueeBox(
  ctx: CanvasRenderingContext2D,
  box: Bounds,
  zoom: number,
): void {
  ctx.save();
  ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 1.4 / zoom;
  ctx.setLineDash([5 / zoom, 3 / zoom]);
  ctx.fillRect(box.minX, box.minY, box.maxX - box.minX, box.maxY - box.minY);
  ctx.strokeRect(box.minX, box.minY, box.maxX - box.minX, box.maxY - box.minY);
  ctx.restore();
}

export function exportBoardToPng(
  elements: BoardElement[],
  theme: ThemeMode,
  title: string,
  canvasBg?: string | null,
): void {
  const padding = 60;
  let minX = 0;
  let minY = 0;
  let maxX = 1280;
  let maxY = 720;

  const visible = elements.filter((e) => e.type !== 'eraser');
  if (visible.length > 0) {
    const first = getElementBounds(visible[0]);
    minX = first.minX;
    minY = first.minY;
    maxX = first.maxX;
    maxY = first.maxY;
    for (const el of visible) {
      const b = getElementBounds(el);
      if (b.minX < minX) minX = b.minX;
      if (b.minY < minY) minY = b.minY;
      if (b.maxX > maxX) maxX = b.maxX;
      if (b.maxY > maxY) maxY = b.maxY;
    }
    minX -= padding;
    minY -= padding;
    maxX += padding;
    maxY += padding;
  }

  const width = Math.max(800, Math.ceil(maxX - minX));
  const height = Math.max(500, Math.ceil(maxY - minY));
  const scale = 2;

  const layer = document.createElement('canvas');
  layer.width = width * scale;
  layer.height = height * scale;
  const lctx = layer.getContext('2d');
  if (!lctx) return;

  lctx.scale(scale, scale);
  lctx.translate(-minX, -minY);
  for (const el of elements) {
    drawElement(lctx, el, theme);
  }

  const finalCanvas = document.createElement('canvas');
  finalCanvas.width = width * scale;
  finalCanvas.height = height * scale;
  const fctx = finalCanvas.getContext('2d');
  if (!fctx) return;

  fctx.fillStyle = resolveCanvasBackground(canvasBg, theme);
  fctx.fillRect(0, 0, finalCanvas.width, finalCanvas.height);
  fctx.drawImage(layer, 0, 0);

  const link = document.createElement('a');
  const safeName = (title || 'pizarra')
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/gi, '-')
    .replace(/^-|-$/g, '');
  link.download = `${safeName || 'pizarra'}.png`;
  link.href = finalCanvas.toDataURL('image/png');
  link.click();
}
