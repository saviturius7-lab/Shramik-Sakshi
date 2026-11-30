import React, { useEffect, useRef } from 'react';

interface ArtisticLandscapeProps {
  opacity?: number;
  flockSize?: number;
}

interface SmoothCloud {
  x: number;
  y: number;
  speed: number;
  w: number;
  h: number;
  opacity: number;
  driftY: number;
  variant: 0 | 1 | 2;
}

interface ShockwaveRipple {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  strength: number;
  opacity: number;
}

const BOID_SPRITE_SHEET_SRC = '/assets/aistudio/image_65d9a9be.png';
const HOUSES_SPRITE_SHEET_SRC = '/assets/aistudio/image_b3ee8191.png';
const WINDMILL_SPRITE_SRC = '/assets/aistudio/image_243d9e86.png';
const SPRITE_FRAME_COUNT = 9;
const SPRITE_CANVAS_SIZE = 280;

interface WindmillParts {
  towerCanvas: HTMLCanvasElement;
  bladeCanvas: HTMLCanvasElement;
  hubCanvas: HTMLCanvasElement;
  towerHeightRatio: number;
  bladeLengthRatio: number;
  hubSizeRatio: number;
}

function extractHouseSprites(img: HTMLImageElement): HTMLCanvasElement[] {
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) return [];

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = srcW;
  srcCanvas.height = srcH;
  const srcCtx = srcCanvas.getContext('2d');
  if (!srcCtx) return [];
  srcCtx.drawImage(img, 0, 0, srcW, srcH);

  const sx = srcW / 474;
  const sy = srcH / 474;

  // Measured exact row & col bands around the 3x3 houses grid
  const rowBounds: Array<[number, number]> = [
    [Math.round(20 * sy), Math.round(156 * sy)],
    [Math.round(182 * sy), Math.round(304 * sy)],
    [Math.round(316 * sy), Math.round(448 * sy)],
  ];
  const colBounds: Array<[number, number]> = [
    [Math.round(10 * sx), Math.round(143 * sx)],
    [Math.round(144 * sx), Math.round(299 * sx)],
    [Math.round(305 * sx), Math.round(457 * sx)],
  ];

  // Sample exact slate exterior bg from corner (0,0)
  const corner = srcCtx.getImageData(2, 2, 1, 1).data;
  const bgR = corner[0];
  const bgG = corner[1];
  const bgB = corner[2];

  const isExteriorOrCastShadow = (r: number, g: number, b: number) => {
    const distBg = Math.abs(r - bgR) + Math.abs(g - bgG) + Math.abs(b - bgB);
    // Cast left shadow on sheet is (90, 116, 165)
    const distShadow = Math.abs(r - 90) + Math.abs(g - 116) + Math.abs(b - 165);
    return distBg <= 52 || distShadow <= 44;
  };

  const houses: HTMLCanvasElement[] = [];

  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const [y0, y1] = rowBounds[r];
      const [x0, x1] = colBounds[c];
      const cw = x1 - x0;
      const ch = y1 - y0;
      if (cw <= 0 || ch <= 0) continue;

      const cellImage = srcCtx.getImageData(x0, y0, cw, ch);
      const data = cellImage.data;
      const visited = new Uint8Array(cw * ch);
      const queue = new Int32Array(cw * ch);
      let head = 0;
      let tail = 0;

      const enqueue = (lx: number, ly: number) => {
        if (lx < 0 || lx >= cw || ly < 0 || ly >= ch) return;
        const idx = ly * cw + lx;
        if (visited[idx]) return;
        const k = idx * 4;
        if (data[k + 3] < 16 || isExteriorOrCastShadow(data[k], data[k + 1], data[k + 2])) {
          visited[idx] = 1;
          queue[tail++] = idx;
        }
      };

      for (let lx = 0; lx < cw; lx++) {
        enqueue(lx, 0);
        enqueue(lx, ch - 1);
      }
      for (let ly = 0; ly < ch; ly++) {
        enqueue(0, ly);
        enqueue(cw - 1, ly);
      }

      while (head < tail) {
        const idx = queue[head++];
        data[idx * 4 + 3] = 0;
        const lx = idx % cw;
        const ly = (idx / cw) | 0;
        if (lx > 0) enqueue(lx - 1, ly);
        if (lx + 1 < cw) enqueue(lx + 1, ly);
        if (ly > 0) enqueue(lx, ly - 1);
        if (ly + 1 < ch) enqueue(lx, ly + 1);
      }

      // Compute tight non-transparent bounding box
      let minX = cw;
      let maxX = -1;
      let minY = ch;
      let maxY = -1;
      for (let ly = 0; ly < ch; ly++) {
        for (let lx = 0; lx < cw; lx++) {
          if (data[(ly * cw + lx) * 4 + 3] > 0) {
            if (lx < minX) minX = lx;
            if (lx > maxX) maxX = lx;
            if (ly < minY) minY = ly;
            if (ly > maxY) maxY = ly;
          }
        }
      }

      if (maxX < minX || maxY < minY) continue;

      const tempCanvas = document.createElement('canvas');
      tempCanvas.width = cw;
      tempCanvas.height = ch;
      const tempCtx = tempCanvas.getContext('2d');
      if (!tempCtx) continue;
      tempCtx.putImageData(cellImage, 0, 0);

      const tightW = maxX - minX + 1;
      const tightH = maxY - minY + 1;
      const trimmed = document.createElement('canvas');
      trimmed.width = tightW;
      trimmed.height = tightH;
      const trimCtx = trimmed.getContext('2d');
      if (!trimCtx) continue;
      trimCtx.imageSmoothingEnabled = false;
      trimCtx.drawImage(tempCanvas, minX, minY, tightW, tightH, 0, 0, tightW, tightH);
      houses.push(trimmed);
    }
  }

  return houses;
}

function extractWindmillParts(img: HTMLImageElement): WindmillParts | null {
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) return null;

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = srcW;
  srcCanvas.height = srcH;
  const srcCtx = srcCanvas.getContext('2d');
  if (!srcCtx) return null;
  srcCtx.drawImage(img, 0, 0, srcW, srcH);

  // Sample uniform grey background inside outer frame (around 5%, 5%)
  const sampleX = Math.max(10, Math.round(srcW * 0.05));
  const sampleY = Math.max(10, Math.round(srcH * 0.05));
  const bgPx = srcCtx.getImageData(sampleX, sampleY, 1, 1).data;
  const bgR = bgPx[0];
  const bgG = bgPx[1];
  const bgB = bgPx[2];

  const fullImgData = srcCtx.getImageData(0, 0, srcW, srcH);
  const data = fullImgData.data;
  const visited = new Uint8Array(srcW * srcH);
  const queue = new Int32Array(srcW * srcH);
  let head = 0;
  let tail = 0;

  const pad = Math.max(6, Math.round(srcW * 0.01));
  const isGreyBg = (r: number, g: number, b: number) =>
    Math.abs(r - bgR) + Math.abs(g - bgG) + Math.abs(b - bgB) <= 44;

  const enqueue = (x: number, y: number) => {
    if (x < pad || x >= srcW - pad || y < pad || y >= srcH - pad) return;
    const idx = y * srcW + x;
    if (visited[idx]) return;
    const k = idx * 4;
    if (isGreyBg(data[k], data[k + 1], data[k + 2])) {
      visited[idx] = 1;
      queue[tail++] = idx;
    }
  };

  // Seed flood fill inside all 4 inner edges
  enqueue(sampleX, sampleY);
  enqueue(srcW - sampleX, sampleY);
  enqueue(sampleX, srcH - sampleY);
  enqueue(srcW - sampleX, srcH - sampleY);

  while (head < tail) {
    const idx = queue[head++];
    data[idx * 4 + 3] = 0;
    const x = idx % srcW;
    const y = (idx / srcW) | 0;
    enqueue(x - 1, y);
    enqueue(x + 1, y);
    enqueue(x, y - 1);
    enqueue(x, y + 1);
  }

  // Clear outer thin frame border completely
  for (let y = 0; y < srcH; y++) {
    for (let x = 0; x < srcW; x++) {
      if (x < pad || x >= srcW - pad || y < pad || y >= srcH - pad) {
        data[(y * srcW + x) * 4 + 3] = 0;
      }
    }
  }

  const keyedCanvas = document.createElement('canvas');
  keyedCanvas.width = srcW;
  keyedCanvas.height = srcH;
  const keyedCtx = keyedCanvas.getContext('2d');
  if (!keyedCtx) return null;
  keyedCtx.putImageData(fullImgData, 0, 0);

  const sx = srcW / 980;
  const sy = srcH / 980;

  // 1. Tower Mast Canvas (cleanly isolated from bottom-right diagonal blade above y=410)
  const mastX0 = Math.round(470 * sx);
  const mastX1 = Math.round(564 * sx);
  const mastY0 = Math.round(325 * sy);
  const mastY1 = Math.round(850 * sy);
  const mastW = mastX1 - mastX0;
  const mastH = mastY1 - mastY0;

  const towerCanvas = document.createElement('canvas');
  towerCanvas.width = mastW;
  towerCanvas.height = mastH;
  const towerCtx = towerCanvas.getContext('2d');
  if (!towerCtx) return null;
  towerCtx.imageSmoothingEnabled = false;
  towerCtx.drawImage(keyedCanvas, mastX0, mastY0, mastW, mastH, 0, 0, mastW, mastH);

  // Trim away the small top-right overlapping diagonal blade segment (x > 543 in original above y=410)
  const towerData = towerCtx.getImageData(0, 0, mastW, mastH);
  const clipRelY = Math.round(85 * sy);
  const clipRelX = Math.round(74 * sx); // ~544 - 470
  for (let ly = 0; ly < clipRelY; ly++) {
    for (let lx = clipRelX; lx < mastW; lx++) {
      towerData.data[(ly * mastW + lx) * 4 + 3] = 0;
    }
  }
  towerCtx.putImageData(towerData, 0, 0);

  // 2. Single Horizontal Pixel-Art Blade (left blade at x=277..506, y=280..338 pointing horizontally from hub)
  const bX0 = Math.round(277 * sx);
  const bX1 = Math.round(506 * sx);
  const bY0 = Math.round(280 * sy);
  const bY1 = Math.round(338 * sy);
  const bladeW = bX1 - bX0;
  const bladeH = bY1 - bY0;

  const bladeCanvas = document.createElement('canvas');
  bladeCanvas.width = bladeW;
  bladeCanvas.height = bladeH;
  const bladeCtx = bladeCanvas.getContext('2d');
  if (!bladeCtx) return null;
  bladeCtx.imageSmoothingEnabled = false;
  bladeCtx.drawImage(keyedCanvas, bX0, bY0, bladeW, bladeH, 0, 0, bladeW, bladeH);

  // 3. Circular Hub Cap centered at (524, 309)
  const hubCx = Math.round(524 * sx);
  const hubCy = Math.round(309 * sy);
  const hubRadius = Math.round(26 * sx);
  const hubSize = hubRadius * 2;

  const hubCanvas = document.createElement('canvas');
  hubCanvas.width = hubSize;
  hubCanvas.height = hubSize;
  const hubCtx = hubCanvas.getContext('2d');
  if (!hubCtx) return null;
  hubCtx.imageSmoothingEnabled = false;
  hubCtx.beginPath();
  hubCtx.arc(hubRadius, hubRadius, hubRadius - 1, 0, Math.PI * 2);
  hubCtx.clip();
  hubCtx.drawImage(
    keyedCanvas,
    hubCx - hubRadius,
    hubCy - hubRadius,
    hubSize,
    hubSize,
    0,
    0,
    hubSize,
    hubSize
  );

  return {
    towerCanvas,
    bladeCanvas,
    hubCanvas,
    towerHeightRatio: mastH / (mastH + Math.round(16 * sy)),
    bladeLengthRatio: bladeW / mastH,
    hubSizeRatio: hubSize / mastH,
  };
}

function extractBoidSpriteFrames(img: HTMLImageElement): HTMLCanvasElement[] {
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) return [];

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = srcW;
  srcCanvas.height = srcH;
  const srcCtx = srcCanvas.getContext('2d');
  if (!srcCtx) return [];

  srcCtx.drawImage(img, 0, 0, srcW, srcH);

  // Split 3x3 sprite grid proportionally (exact clean gaps at ~37%/66.7% height and ~33.4%/65.8% width)
  const rowSplits: Array<[number, number]> = [
    [0, Math.round(srcH * (303 / 820))],
    [Math.round(srcH * (303 / 820)), Math.round(srcH * (547 / 820))],
    [Math.round(srcH * (547 / 820)), srcH],
  ];
  const colSplits: Array<[number, number]> = [
    [0, Math.round(srcW * (274 / 820))],
    [Math.round(srcW * (274 / 820)), Math.round(srcW * (540 / 820))],
    [Math.round(srcW * (540 / 820)), srcW],
  ];

  const isCheckerBg = (r: number, g: number, b: number) =>
    Math.min(r, g, b) >= 210 && Math.max(r, g, b) - Math.min(r, g, b) <= 24;

  const frames: HTMLCanvasElement[] = [];

  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const [y0, y1] = rowSplits[r];
      const [x0, x1] = colSplits[c];
      const cw = x1 - x0;
      const ch = y1 - y0;

      const cellImage = srcCtx.getImageData(x0, y0, cw, ch);
      const data = cellImage.data;
      const bgMask = new Uint8Array(cw * ch);

      let cheekSumX = 0;
      let cheekSumY = 0;
      let cheekCount = 0;
      let minLx = cw;
      let maxLx = 0;
      let minLy = ch;
      let maxLy = 0;

      // Key out neutral checkerboard gray/white background (including enclosed feather gaps)
      for (let ly = 0; ly < ch; ly++) {
        for (let lx = 0; lx < cw; lx++) {
          const pIdx = ly * cw + lx;
          const k = pIdx * 4;
          const R = data[k];
          const G = data[k + 1];
          const B = data[k + 2];
          if (data[k + 3] < 16 || isCheckerBg(R, G, B)) {
            bgMask[pIdx] = 1;
            data[k + 3] = 0;
          } else {
            if (lx < minLx) minLx = lx;
            if (lx > maxLx) maxLx = lx;
            if (ly < minLy) minLy = ly;
            if (ly > maxLy) maxLy = ly;
            // Light blue cheek patch gives a consistent anatomical torso/head anchor across all 9 flap poses
            if (B > 180 && R > 110 && R < 185 && B - R > 45) {
              cheekSumX += lx;
              cheekSumY += ly;
              cheekCount++;
            }
          }
        }
      }

      // Soften 1px anti-aliased fringe adjacent to removed checkerboard
      for (let ly = 1; ly < ch - 1; ly++) {
        for (let lx = 1; lx < cw - 1; lx++) {
          const pIdx = ly * cw + lx;
          if (bgMask[pIdx]) continue;
          const hasBgNeighbor =
            bgMask[pIdx - 1] || bgMask[pIdx + 1] || bgMask[pIdx - cw] || bgMask[pIdx + cw];
          if (!hasBgNeighbor) continue;
          const k = pIdx * 4;
          const R = data[k];
          const G = data[k + 1];
          const B = data[k + 2];
          if (Math.min(R, G, B) >= 175 && Math.max(R, G, B) - Math.min(R, G, B) <= 36) {
            const avg = (R + G + B) / 3;
            data[k + 3] = Math.max(0, Math.min(255, Math.round((230 - avg) * 4)));
          }
        }
      }

      const cellCanvas = document.createElement('canvas');
      cellCanvas.width = cw;
      cellCanvas.height = ch;
      const cellCtx = cellCanvas.getContext('2d');
      if (!cellCtx) continue;
      cellCtx.putImageData(cellImage, 0, 0);

      // Normalize onto fixed 280x280 canvas anchored around bird torso center for rock-steady wing cycles
      const anchorX =
        cheekCount > 0 ? cheekSumX / cheekCount - 48 * (srcW / 820) : (minLx + maxLx) / 2;
      const anchorY =
        cheekCount > 0 ? cheekSumY / cheekCount + 6 * (srcH / 820) : (minLy + maxLy) / 2;

      const frameCanvas = document.createElement('canvas');
      frameCanvas.width = SPRITE_CANVAS_SIZE;
      frameCanvas.height = SPRITE_CANVAS_SIZE;
      const frameCtx = frameCanvas.getContext('2d');
      if (!frameCtx) continue;

      const normScale = 820 / srcW;
      frameCtx.drawImage(
        cellCanvas,
        0,
        0,
        cw,
        ch,
        SPRITE_CANVAS_SIZE / 2 - anchorX * normScale,
        SPRITE_CANVAS_SIZE / 2 - anchorY * normScale,
        cw * normScale,
        ch * normScale
      );

      frames.push(frameCanvas);
    }
  }

  return frames;
}

// --------------------------------------------------------------------------------
// 2D VECTOR UTILITY FOR CRAIG REYNOLDS FLOCKING
// --------------------------------------------------------------------------------
class Vec2 {
  constructor(public x: number = 0, public y: number = 0) {}

  add(v: Vec2): Vec2 {
    this.x += v.x;
    this.y += v.y;
    return this;
  }

  sub(v: Vec2): Vec2 {
    this.x -= v.x;
    this.y -= v.y;
    return this;
  }

  mult(n: number): Vec2 {
    this.x *= n;
    this.y *= n;
    return this;
  }

  div(n: number): Vec2 {
    if (n !== 0) {
      this.x /= n;
      this.y /= n;
    }
    return this;
  }

  mag(): number {
    return Math.sqrt(this.x * this.x + this.y * this.y);
  }

  magSq(): number {
    return this.x * this.x + this.y * this.y;
  }

  heading(): number {
    return Math.atan2(this.y, this.x);
  }

  normalize(): Vec2 {
    const m = this.mag();
    if (m > 0.00001) {
      this.div(m);
    }
    return this;
  }

  limit(max: number): Vec2 {
    const mSq = this.magSq();
    if (mSq > max * max) {
      this.div(Math.sqrt(mSq)).mult(max);
    }
    return this;
  }

  dist(v: Vec2): number {
    const dx = this.x - v.x;
    const dy = this.y - v.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  clone(): Vec2 {
    return new Vec2(this.x, this.y);
  }
}

// --------------------------------------------------------------------------------
// CRAIG REYNOLDS BOID CLASS: SEPARATION, ALIGNMENT, COHESION & WING KINEMATICS
// --------------------------------------------------------------------------------
class FlockBoid {
  pos: Vec2;
  vel: Vec2;
  acc: Vec2;
  zDepth: number; // 0.45 (distant) to 1.0 (foreground)
  maxSpeed: number;
  maxForce: number;
  wingPhase: number;
  wingSpeed: number;
  prevHeading: number;
  bankAngle: number;
  size: number;
  isGliding: boolean;
  subFlockId: number;

  constructor(width: number, height: number, subFlockId: number = 0) {
    // Distribute birds across 3 calm horizontal wind streams in the upper sky
    const initX = Math.random() * width;
    const streamCenterY = height * (0.12 + subFlockId * 0.11);
    const initY = streamCenterY + (Math.random() - 0.5) * (height * 0.06);
    this.pos = new Vec2(initX, initY);

    // Initial velocity: steady, cohesive eastward glide
    const initialAngle = (Math.random() - 0.5) * 0.14;
    this.zDepth = 0.45 + Math.random() * 0.55;
    this.size = (3.8 + Math.random() * 1.4) * this.zDepth;
    this.maxSpeed = (1.35 + Math.random() * 0.35) * (0.78 + this.zDepth * 0.25);
    this.maxForce = 0.022 + Math.random() * 0.008;

    const initialSpeed = this.maxSpeed * (0.85 + Math.random() * 0.15);
    this.vel = new Vec2(Math.cos(initialAngle) * initialSpeed, Math.sin(initialAngle) * initialSpeed);
    this.acc = new Vec2(0, 0);

    this.wingPhase = Math.random() * Math.PI * 2;
    this.wingSpeed = 0.11 + Math.random() * 0.04;
    this.prevHeading = this.vel.heading();
    this.bankAngle = 0;
    this.isGliding = Math.random() < 0.25;
    this.subFlockId = subFlockId;
  }

  applyForce(force: Vec2) {
    this.acc.add(force);
  }

  // Craig Reynolds Steering Rule 1: Separation
  // Maintain smooth comfortable spacing without erratic bouncing
  separate(boids: FlockBoid[]): Vec2 {
    const desiredSeparation = 38 * this.zDepth;
    const steer = new Vec2(0, 0);
    let count = 0;

    for (let i = 0; i < boids.length; i++) {
      const other = boids[i];
      if (other === this) continue;
      const d = this.pos.dist(other.pos);
      if (d > 0 && d < desiredSeparation) {
        const diff = this.pos.clone().sub(other.pos);
        diff.normalize();
        diff.div(d);
        steer.add(diff);
        count++;
      }
    }

    if (count > 0) {
      steer.div(count);
      if (steer.mag() > 0) {
        steer.normalize();
        steer.mult(this.maxSpeed);
        steer.sub(this.vel);
        steer.limit(this.maxForce * 1.2);
      }
    }
    return steer;
  }

  // Craig Reynolds Steering Rule 2: Alignment
  // Strongly match local flockmates for graceful, unified motion
  align(boids: FlockBoid[]): Vec2 {
    const neighborDist = 140 * this.zDepth;
    const sum = new Vec2(0, 0);
    let count = 0;

    for (let i = 0; i < boids.length; i++) {
      const other = boids[i];
      if (other === this) continue;
      const sameSubFlockBonus = other.subFlockId === this.subFlockId ? 1.35 : 0.7;
      const d = this.pos.dist(other.pos);
      if (d > 0 && d < neighborDist * sameSubFlockBonus) {
        sum.add(other.vel);
        count++;
      }
    }

    if (count > 0) {
      sum.div(count);
      sum.normalize();
      sum.mult(this.maxSpeed);
      const steer = sum.sub(this.vel);
      steer.limit(this.maxForce);
      return steer;
    }
    return new Vec2(0, 0);
  }

  // Craig Reynolds Steering Rule 3: Cohesion
  // Gently cohere toward stream neighbors
  cohere(boids: FlockBoid[]): Vec2 {
    const neighborDist = 170 * this.zDepth;
    const sum = new Vec2(0, 0);
    let count = 0;

    for (let i = 0; i < boids.length; i++) {
      const other = boids[i];
      if (other === this) continue;
      const sameSubFlockBonus = other.subFlockId === this.subFlockId ? 1.35 : 0.65;
      const d = this.pos.dist(other.pos);
      if (d > 0 && d < neighborDist * sameSubFlockBonus) {
        sum.add(other.pos);
        count++;
      }
    }

    if (count > 0) {
      sum.div(count);
      return this.seek(sum);
    }
    return new Vec2(0, 0);
  }

  // Seek target position
  seek(target: Vec2): Vec2 {
    const desired = target.clone().sub(this.pos);
    desired.normalize();
    desired.mult(this.maxSpeed);
    const steer = desired.sub(this.vel);
    steer.limit(this.maxForce);
    return steer;
  }

  // Smooth Wind-Stream Guidance & Soft Sky Containment
  containSky(width: number, height: number, timeSec: number): Vec2 {
    const topMargin = height * 0.06;
    const horizonLimit = height * 0.48;
    const baseStreamY = height * (0.12 + this.subFlockId * 0.11);
    const waveY =
      Math.sin(this.pos.x * 0.0022 + timeSec * 0.45 + this.subFlockId * 1.9) *
      (height * 0.035);
    const targetY = Math.max(topMargin, Math.min(horizonLimit, baseStreamY + waveY));

    const desiredVy = (targetY - this.pos.y) * 0.02;
    const desired = new Vec2(this.maxSpeed * 0.96, desiredVy);
    desired.normalize().mult(this.maxSpeed);

    const steer = desired.sub(this.vel);
    steer.limit(this.maxForce * 0.85);

    if (this.pos.y < topMargin) {
      steer.y += (topMargin - this.pos.y) * 0.012;
    } else if (this.pos.y > horizonLimit) {
      steer.y += (horizonLimit - this.pos.y) * 0.015;
    }

    void width;
    return steer;
  }

  // Gentle Pointer Parting (avoids startling/chaotic scatter)
  reactToPointer(pointerX: number, pointerY: number, hasPointer: boolean): Vec2 {
    if (!hasPointer) return new Vec2(0, 0);

    const pointerPos = new Vec2(pointerX, pointerY);
    const d = this.pos.dist(pointerPos);
    const avoidDist = 105;

    if (d > 0 && d < avoidDist) {
      const diff = this.pos.clone().sub(pointerPos);
      diff.normalize();
      diff.mult(this.maxSpeed * 1.2);
      const steer = diff.sub(this.vel);
      steer.limit(this.maxForce * 1.5);
      return steer;
    }
    return new Vec2(0, 0);
  }

  // Shockwave Ripple Reaction
  reactToRipples(ripples: ShockwaveRipple[]): Vec2 {
    const steer = new Vec2(0, 0);
    for (let i = 0; i < ripples.length; i++) {
      const rip = ripples[i];
      const d = this.pos.dist(new Vec2(rip.x, rip.y));
      const waveBand = Math.abs(d - rip.radius);
      if (waveBand < 45 && rip.opacity > 0.1) {
        const diff = this.pos.clone().sub(new Vec2(rip.x, rip.y));
        diff.normalize();
        diff.mult(rip.strength * this.maxSpeed * 1.4);
        steer.add(diff);
      }
    }
    return steer.limit(this.maxForce * 1.8);
  }

  // Update physical kinematics, flapping & banking
  update(
    boids: FlockBoid[],
    width: number,
    height: number,
    pointerX: number,
    pointerY: number,
    hasPointer: boolean,
    ripples: ShockwaveRipple[],
    timeSec: number = 0
  ) {
    // 1. Calculate Reynolds Flocking Forces (tuned for smooth, non-haphazard flow)
    const sep = this.separate(boids);
    const ali = this.align(boids);
    const coh = this.cohere(boids);
    const skyStream = this.containSky(width, height, timeSec);
    const evade = this.reactToPointer(pointerX, pointerY, hasPointer);
    const rippleImpulse = this.reactToRipples(ripples);

    sep.mult(1.15);
    ali.mult(1.7);
    coh.mult(0.95);
    skyStream.mult(1.25);
    evade.mult(0.95);

    this.applyForce(sep);
    this.applyForce(ali);
    this.applyForce(coh);
    this.applyForce(skyStream);
    this.applyForce(evade);
    this.applyForce(rippleImpulse);

    // 2. Integrate Velocity & Position smoothly
    this.vel.add(this.acc);
    this.vel.limit(this.maxSpeed);
    this.pos.add(this.vel);
    this.acc.mult(0);

    // 3. Wrap horizontally around world bounds while keeping sub-flock altitude continuity
    const streamCenterY = height * (0.12 + this.subFlockId * 0.11);
    if (this.pos.x > width + 50) {
      this.pos.x = -50;
      this.pos.y = streamCenterY + (Math.random() - 0.5) * 32;
      this.vel.y *= 0.35;
    } else if (this.pos.x < -50) {
      this.pos.x = width + 50;
      this.pos.y = streamCenterY + (Math.random() - 0.5) * 32;
      this.vel.y *= 0.35;
    }

    // 4. Gentle Banking (Roll Angle) Calculation
    const currentHeading = this.vel.heading();
    let dHeading = currentHeading - this.prevHeading;
    while (dHeading > Math.PI) dHeading -= Math.PI * 2;
    while (dHeading < -Math.PI) dHeading += Math.PI * 2;

    const targetBank = Math.max(-0.35, Math.min(0.35, dHeading * 5.0));
    this.bankAngle += (targetBank - this.bankAngle) * 0.08;
    this.prevHeading = currentHeading;

    // 5. Calm Wing Flap & Glide Rhythm
    const speedRatio = this.vel.mag() / this.maxSpeed;
    const isTurning = Math.abs(dHeading) > 0.02 || evade.mag() > 0.08;

    if (isTurning || Math.random() < 0.008) {
      this.isGliding = false;
      this.wingSpeed = 0.12 + speedRatio * 0.04;
    } else if (!this.isGliding && Math.random() < 0.012) {
      this.isGliding = true;
    }

    if (!this.isGliding) {
      this.wingPhase += this.wingSpeed;
    } else {
      this.wingPhase = Math.PI * 0.15 + Math.sin(timeSec * 2.5) * 0.05;
    }
  }

  // Draw Animated 9-Frame Pasted Bird Sprite Model (falls back to minimal silhouette only if asset fails)
  draw(ctx: CanvasRenderingContext2D, spriteFrames: HTMLCanvasElement[] | null, spriteFailed: boolean) {
    if ((!spriteFrames || spriteFrames.length < SPRITE_FRAME_COUNT) && !spriteFailed) {
      return;
    }

    ctx.save();
    ctx.translate(this.pos.x, this.pos.y);

    const heading = this.vel.heading();
    ctx.rotate(heading);

    // Keep bird upright when steering leftward and apply smooth aerodynamic bank tilt
    const uprightFlip = Math.cos(heading) < 0 ? -1 : 1;
    ctx.scale(1, uprightFlip * Math.cos(this.bankAngle));

    if (spriteFrames && spriteFrames.length === SPRITE_FRAME_COUNT) {
      const normalizedPhase =
        ((this.wingPhase % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      const frameIndex = this.isGliding
        ? 3 // Row 1 Col 0 gliding pose
        : Math.floor((normalizedPhase / (Math.PI * 2)) * SPRITE_FRAME_COUNT) %
          SPRITE_FRAME_COUNT;

      const drawSize = this.size * 6.2;
      ctx.globalAlpha = 0.84 + this.zDepth * 0.16;
      ctx.drawImage(
        spriteFrames[frameIndex],
        -drawSize / 2,
        -drawSize / 2,
        drawSize,
        drawSize
      );
      ctx.restore();
      return;
    }

    // Minimal fallback only if sprite asset fails to load
    const s = this.size;
    const flap = Math.sin(this.wingPhase);
    const wingDip = flap * (s * 0.75);
    const alpha = 0.72 + this.zDepth * 0.28;
    ctx.fillStyle = `rgba(38, 65, 148, ${alpha})`;
    ctx.beginPath();
    ctx.moveTo(s * 1.2, 0);
    ctx.quadraticCurveTo(0, s * 0.25, -s * 1.1, 0);
    ctx.quadraticCurveTo(0, -s * 0.25, s * 1.2, 0);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(s * 0.3, 0);
    ctx.lineTo(-s * 0.6, -s * 1.8 - wingDip);
    ctx.lineTo(-s * 0.2, 0);
    ctx.lineTo(-s * 0.6, s * 1.8 + wingDip);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

// --------------------------------------------------------------------------------
// MAIN COMPONENT: ARTISTIC LANDSCAPE + CRAIG REYNOLDS BOIDS FLOCK
// --------------------------------------------------------------------------------
export const BoidsCanvas: React.FC<ArtisticLandscapeProps> = ({ 
  opacity = 1,
  flockSize = 38 
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mouseRef = useRef<{ 
    x: number; 
    y: number; 
    targetX: number; 
    targetY: number;
    hasPointer: boolean;
  }>({
    x: 0,
    y: 0,
    targetX: 0,
    targetY: 0,
    hasPointer: false,
  });

  const ripplesRef = useRef<ShockwaveRipple[]>([]);
  const boidsRef = useRef<FlockBoid[]>([]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const motionQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    let prefersReducedMotion = Boolean(motionQuery?.matches);

    const handleResize = () => {
      if (!canvas) return;
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', handleResize);

    const handlePointerMove = (e: PointerEvent) => {
      if (prefersReducedMotion) return;
      mouseRef.current.targetX = e.clientX;
      mouseRef.current.targetY = e.clientY;
      mouseRef.current.hasPointer = true;
    };

    const handlePointerLeave = () => {
      mouseRef.current.hasPointer = false;
    };

    const handleEnvCelebration = () => {
      if (prefersReducedMotion) return;
      ripplesRef.current.push({
        x: width * (0.35 + Math.random() * 0.3),
        y: height * (0.22 + Math.random() * 0.18),
        radius: 12,
        maxRadius: Math.min(width, height) * 0.38,
        strength: 1.2,
        opacity: 0.75,
      });
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerleave', handlePointerLeave);
    window.addEventListener('shramik-env-celebration', handleEnvCelebration);

    let spriteFrames: HTMLCanvasElement[] | null = null;
    let spriteFailed = false;
    let houseSprites: HTMLCanvasElement[] | null = null;
    let windmillParts: WindmillParts | null = null;
    let isDisposed = false;

    const spriteSheetImg = new Image();
    spriteSheetImg.onload = () => {
      if (isDisposed) return;
      const extracted = extractBoidSpriteFrames(spriteSheetImg);
      if (extracted.length === SPRITE_FRAME_COUNT) {
        spriteFrames = extracted;
        if (prefersReducedMotion) {
          render();
        }
      } else {
        spriteFailed = true;
      }
    };
    spriteSheetImg.onerror = () => {
      if (isDisposed) return;
      spriteFailed = true;
    };
    spriteSheetImg.src = BOID_SPRITE_SHEET_SRC;

    const housesSheetImg = new Image();
    housesSheetImg.onload = () => {
      if (isDisposed) return;
      const extracted = extractHouseSprites(housesSheetImg);
      if (extracted.length > 0) {
        houseSprites = extracted;
        if (prefersReducedMotion) {
          render();
        }
      }
    };
    housesSheetImg.src = HOUSES_SPRITE_SHEET_SRC;

    const windmillImg = new Image();
    windmillImg.onload = () => {
      if (isDisposed) return;
      const parts = extractWindmillParts(windmillImg);
      if (parts) {
        windmillParts = parts;
        if (prefersReducedMotion) {
          render();
        }
      }
    };
    windmillImg.src = WINDMILL_SPRITE_SRC;

    // --------------------------------------------------------------------------------
    // 1. INITIALIZE CRAIG REYNOLDS BOIDS FLOCK (38 Birds in 3 Organic Sub-flocks)
    // --------------------------------------------------------------------------------
    const boids: FlockBoid[] = [];
    const count = flockSize || 38;
    for (let i = 0; i < count; i++) {
      // Group into 3 natural sub-flocks across the twilight sky
      const subFlockId = i % 3;
      boids.push(new FlockBoid(width, height, subFlockId));
    }
    boidsRef.current = boids;

    // --------------------------------------------------------------------------------
    // 2. SMOOTH FULLY WHITE CLOUDS (Continuous pillowy curves, NO black lines, NO circles)
    // --------------------------------------------------------------------------------
    const clouds: SmoothCloud[] = [
      {
        x: width * 0.12,
        y: height * 0.11,
        speed: 0.16,
        w: 230,
        h: 76,
        opacity: 0.96,
        driftY: 0,
        variant: 0,
      },
      {
        x: width * 0.52,
        y: height * 0.07,
        speed: 0.12,
        w: 270,
        h: 90,
        opacity: 0.98,
        driftY: 1.4,
        variant: 2,
      },
      {
        x: width * 0.82,
        y: height * 0.17,
        speed: 0.2,
        w: 190,
        h: 65,
        opacity: 0.94,
        driftY: 2.8,
        variant: 1,
      },
      {
        x: width * 0.04,
        y: height * 0.26,
        speed: 0.14,
        w: 220,
        h: 72,
        opacity: 0.95,
        driftY: 4.1,
        variant: 0,
      },
      {
        x: width * 0.68,
        y: height * 0.31,
        speed: 0.11,
        w: 200,
        h: 68,
        opacity: 0.92,
        driftY: 1.9,
        variant: 1,
      },
    ];

    // Grass marks on fields (pre-computed coordinates for performance)
    const grassMarks: Array<{ xRatio: number; yOffset: number; len: number; angle: number; phase: number }> = [];
    for (let i = 0; i < 160; i++) {
      grassMarks.push({
        xRatio: Math.random(),
        yOffset: 25 + Math.random() * 340,
        len: 7 + Math.random() * 8,
        angle: -0.22 + Math.random() * 0.44,
        phase: Math.random() * Math.PI * 2,
      });
    }

    // Cached offscreen grain pattern (opacity 0.03)
    const grainCanvas = document.createElement('canvas');
    grainCanvas.width = 96;
    grainCanvas.height = 96;
    const gCtx = grainCanvas.getContext('2d');
    if (gCtx) {
      for (let gx = 0; gx < 96; gx += 2) {
        for (let gy = 0; gy < 96; gy += 2) {
          const n = ((gx * 73 + gy * 139) % 29) / 29;
          if (n > 0.6) {
            gCtx.fillStyle = n > 0.82 ? 'rgba(35, 43, 40, 0.035)' : 'rgba(255, 253, 248, 0.03)';
            gCtx.fillRect(gx, gy, 2, 2);
          }
        }
      }
    }
    const grainPattern = ctx.createPattern(grainCanvas, 'repeat');

    // --------------------------------------------------------------------------------
    // RENDER FUNCTIONS
    // --------------------------------------------------------------------------------

    // Draw Artistic 2D Pink-Yellowish Sky with Gradient
    const drawSky = () => {
      const skyGrad = ctx.createLinearGradient(0, 0, 0, height * 0.75);
      skyGrad.addColorStop(0, '#eb789c'); // Rich warm storybook pink
      skyGrad.addColorStop(0.35, '#f49ab8'); // Radiant pastel pink
      skyGrad.addColorStop(0.62, '#fec397'); // Warm peach-coral
      skyGrad.addColorStop(0.88, '#fde68a'); // Luminous golden sunset yellow
      skyGrad.addColorStop(1, '#fff3b0'); // Radiant horizon glow

      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, width, height);

      // Soft sun warmth glow near right-center horizon
      const sunX = width * 0.65;
      const sunY = height * 0.52;
      const sunGrad = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, width * 0.4);
      sunGrad.addColorStop(0, 'rgba(255, 250, 220, 0.45)');
      sunGrad.addColorStop(0.4, 'rgba(254, 230, 138, 0.22)');
      sunGrad.addColorStop(1, 'rgba(254, 230, 138, 0)');
      ctx.fillStyle = sunGrad;
      ctx.fillRect(0, 0, width, height);
    };

    // Draw Smooth, Fully White Pillowy Cloud (NO circles, NO black lines, pure white)
    const drawCloud = (c: SmoothCloud, parallaxX: number) => {
      ctx.save();
      const cx = c.x + parallaxX * 0.3;
      const cy = c.y + Math.sin(c.driftY) * 5;
      ctx.translate(cx, cy);

      const w = c.w;
      const h = c.h;

      ctx.fillStyle = `rgba(255, 255, 255, ${c.opacity})`;
      ctx.beginPath();
      if (c.variant === 0) {
        ctx.moveTo(-w * 0.46, h * 0.25);
        ctx.quadraticCurveTo(0, h * 0.28, w * 0.46, h * 0.25);
        ctx.bezierCurveTo(w * 0.53, h * 0.18, w * 0.54, -h * 0.12, w * 0.42, -h * 0.24);
        ctx.bezierCurveTo(w * 0.38, -h * 0.52, w * 0.16, -h * 0.58, w * 0.05, -h * 0.38);
        ctx.bezierCurveTo(-w * 0.04, -h * 0.72, -w * 0.25, -h * 0.68, -w * 0.3, -h * 0.35);
        ctx.bezierCurveTo(-w * 0.44, -h * 0.42, -w * 0.54, -h * 0.12, -w * 0.46, h * 0.25);
      } else if (c.variant === 1) {
        ctx.moveTo(-w * 0.48, h * 0.2);
        ctx.quadraticCurveTo(0, h * 0.22, w * 0.48, h * 0.2);
        ctx.bezierCurveTo(w * 0.55, h * 0.12, w * 0.52, -h * 0.16, w * 0.36, -h * 0.28);
        ctx.bezierCurveTo(w * 0.26, -h * 0.45, w * 0.06, -h * 0.46, -w * 0.06, -h * 0.3);
        ctx.bezierCurveTo(-w * 0.18, -h * 0.55, -w * 0.36, -h * 0.5, -w * 0.42, -h * 0.22);
        ctx.bezierCurveTo(-w * 0.54, -h * 0.12, -w * 0.55, h * 0.12, -w * 0.48, h * 0.2);
      } else {
        ctx.moveTo(-w * 0.46, h * 0.28);
        ctx.quadraticCurveTo(0, h * 0.3, w * 0.46, h * 0.28);
        ctx.bezierCurveTo(w * 0.54, h * 0.2, w * 0.55, -h * 0.08, w * 0.44, -h * 0.22);
        ctx.bezierCurveTo(w * 0.42, -h * 0.5, w * 0.22, -h * 0.58, w * 0.12, -h * 0.42);
        ctx.bezierCurveTo(w * 0.04, -h * 0.78, -w * 0.18, -h * 0.76, -w * 0.22, -h * 0.45);
        ctx.bezierCurveTo(-w * 0.32, -h * 0.6, -w * 0.45, -h * 0.48, -w * 0.42, -h * 0.2);
        ctx.bezierCurveTo(-w * 0.55, -h * 0.08, -w * 0.54, h * 0.2, -w * 0.46, h * 0.28);
      }
      ctx.closePath();
      ctx.fill();

      // Subtle highlights
      ctx.fillStyle = `rgba(255, 255, 255, 0.45)`;
      ctx.beginPath();
      ctx.ellipse(-w * 0.1, -h * 0.28, w * 0.26, h * 0.2, -0.08, 0, Math.PI * 2);
      ctx.fill();

      ctx.beginPath();
      ctx.ellipse(w * 0.18, -h * 0.18, w * 0.18, h * 0.15, 0.08, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    };

    // Helper to draw pixel-art spinning wind turbine using image_243d9e86.png
    const drawPixelWindmill = (
      wmX: number,
      wmBaseY: number,
      towerHeight: number,
      angleRad: number
    ) => {
      if (windmillParts) {
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        const { towerCanvas, bladeCanvas, hubCanvas, bladeLengthRatio, hubSizeRatio } = windmillParts;
        const towerW = towerHeight * (towerCanvas.width / towerCanvas.height);

        // Soft ground shadow oval
        ctx.fillStyle = 'rgba(35, 43, 40, 0.18)';
        ctx.beginPath();
        ctx.ellipse(wmX, wmBaseY, towerW * 0.85, 3.5, 0, 0, Math.PI * 2);
        ctx.fill();

        // Mast anchored cleanly at wmBaseY
        ctx.drawImage(towerCanvas, wmX - towerW / 2, wmBaseY - towerHeight, towerW, towerHeight);

        // Rotating 3-blade rotor centered at hub near top of mast
        const hubX = wmX + towerW * 0.05;
        const hubY = wmBaseY - towerHeight + towerHeight * 0.03;
        const bladeLen = towerHeight * bladeLengthRatio;
        const bladeH = bladeLen * (bladeCanvas.height / bladeCanvas.width);

        ctx.save();
        ctx.translate(hubX, hubY);
        ctx.rotate(angleRad);
        for (let b = 0; b < 3; b++) {
          ctx.rotate((Math.PI * 2) / 3);
          ctx.drawImage(bladeCanvas, -bladeLen, -bladeH / 2, bladeLen, bladeH);
        }
        ctx.restore();

        // Hub cap
        const hubDraw = towerHeight * hubSizeRatio;
        ctx.drawImage(hubCanvas, hubX - hubDraw / 2, hubY - hubDraw / 2, hubDraw, hubDraw);

        ctx.restore();
        return;
      }

      // Minimal geometric fallback only while sprite asset loads
      ctx.save();
      ctx.strokeStyle = '#232B28';
      ctx.lineWidth = 1.8;
      ctx.fillStyle = '#F4EDE0';
      ctx.beginPath();
      ctx.moveTo(wmX - 8, wmBaseY);
      ctx.lineTo(wmX - 4, wmBaseY - towerHeight * 0.85);
      ctx.lineTo(wmX + 4, wmBaseY - towerHeight * 0.85);
      ctx.lineTo(wmX + 8, wmBaseY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };

    // Helper to draw pixel-art house sprite anchored cleanly on groundY
    const drawPixelHouseSprite = (
      hx: number,
      groundY: number,
      targetHeight: number,
      variantIndex: number
    ) => {
      if (!houseSprites || houseSprites.length === 0) return false;
      const sprite = houseSprites[variantIndex % houseSprites.length];
      const drawH = targetHeight;
      const drawW = drawH * (sprite.width / sprite.height);

      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = 'rgba(35, 43, 40, 0.2)';
      ctx.beginPath();
      ctx.ellipse(hx, groundY + 1, drawW * 0.44, Math.max(3, drawH * 0.07), 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.drawImage(sprite, hx - drawW / 2, groundY - drawH, drawW, drawH);
      ctx.restore();
      return true;
    };

    // Draw Distant Pixel-Art Windmills, Village Houses & Trees on Ridge
    const drawDistantLandscape = (horizonY: number, parallaxX: number, timeSec: number) => {
      ctx.save();
      ctx.strokeStyle = '#232B28';
      ctx.lineWidth = 1.8;
      ctx.lineJoin = 'round';

      // Distant Pixel-Art Windmills (left ridge & far right hill)
      const angleMain = prefersReducedMotion ? 0.35 : timeSec * 0.52;
      const angleDist = prefersReducedMotion ? 1.15 : timeSec * 0.41 + 1.2;
      drawPixelWindmill(width * 0.2 + parallaxX * 5, horizonY - 2, 74, angleMain);
      drawPixelWindmill(width * 0.89 + parallaxX * 4, horizonY - 9, 54, angleDist);

      // Small pixel-art village houses along ridge from image_b3ee8191.png
      const cottages = [
        { x: width * 0.72 + parallaxX * 6, y: horizonY + 1, h: 42, idx: 5 },
        { x: width * 0.8 + parallaxX * 6, y: horizonY - 4, h: 36, idx: 4 },
        { x: width * 0.12 + parallaxX * 5, y: horizonY + 3, h: 38, idx: 0 },
      ];
      cottages.forEach((c) => {
        if (!drawPixelHouseSprite(c.x, c.y, c.h, c.idx)) {
          const w = 24;
          const h = 16;
          ctx.fillStyle = '#F0789A';
          ctx.fillRect(c.x - w / 2, c.y - h, w, h);
          ctx.strokeRect(c.x - w / 2, c.y - h, w, h);
        }
      });

      // Clustered rounded trees
      const trees = [
        { x: width * 0.27 + parallaxX * 7, y: horizonY + 14, r: 14 },
        { x: width * 0.66 + parallaxX * 7, y: horizonY + 10, r: 13 },
        { x: width * 0.85 + parallaxX * 8, y: horizonY + 16, r: 15 },
      ];
      trees.forEach((tr, idx) => {
        ctx.fillStyle = '#5C2D38';
        ctx.fillRect(tr.x - 2.5, tr.y - 6, 5, 11);
        ctx.strokeRect(tr.x - 2.5, tr.y - 6, 5, 11);
        ctx.fillStyle = idx % 2 === 0 ? '#7A9632' : '#8CA838';
        ctx.beginPath();
        ctx.arc(tr.x, tr.y - 11, tr.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });

      ctx.restore();
    };

    // Draw Rolling Green Fields (Endless fields till the horizon)
    const drawFields = (parallaxX: number, parallaxY: number, timeSec: number) => {
      const horizonY = height * 0.54 + parallaxY * 8;
      ctx.save();

      drawDistantLandscape(horizonY, parallaxX, timeSec);

      // Layer 1: Distant Horizon Ridge
      ctx.fillStyle = '#7a9632';
      ctx.strokeStyle = '#232b28';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-50, horizonY);
      ctx.bezierCurveTo(
        width * 0.25 + parallaxX * 5,
        horizonY - 26,
        width * 0.55 + parallaxX * 5,
        horizonY + 18,
        width + 50,
        horizonY - 15
      );
      ctx.lineTo(width + 50, height + 50);
      ctx.lineTo(-50, height + 50);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Layer 2: Mid-distance Rolling Hill
      const midHillY = horizonY + 35;
      ctx.fillStyle = '#8ca838';
      ctx.beginPath();
      ctx.moveTo(-50, midHillY + 30);
      ctx.bezierCurveTo(
        width * 0.3 + parallaxX * 8,
        midHillY - 32,
        width * 0.7 + parallaxX * 8,
        midHillY + 12,
        width + 50,
        midHillY - 45
      );
      ctx.lineTo(width + 50, height + 50);
      ctx.lineTo(-50, height + 50);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Layer 3: Main Foreground Rolling Slope
      const foreY = horizonY + 70;
      ctx.fillStyle = '#9cb63e';
      ctx.beginPath();
      ctx.moveTo(-50, foreY + 45);
      ctx.bezierCurveTo(
        width * 0.35 + parallaxX * 12,
        foreY - 20,
        width * 0.75 + parallaxX * 12,
        foreY + 28,
        width + 50,
        foreY - 35
      );
      ctx.lineTo(width + 50, height + 50);
      ctx.lineTo(-50, height + 50);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Winding Country Lane / Path
      const houseX = width * 0.52 + parallaxX * 10;
      const houseY = foreY + 12;

      ctx.fillStyle = '#ebd689';
      ctx.strokeStyle = '#232b28';
      ctx.lineWidth = 2.0;

      ctx.beginPath();
      ctx.moveTo(width * 0.44 + parallaxX * 18, height + 10);
      ctx.bezierCurveTo(
        width * 0.48 + parallaxX * 14,
        height * 0.88,
        width * 0.42 + parallaxX * 12,
        houseY + 90,
        houseX - 5,
        houseY + 34
      );
      ctx.lineTo(houseX + 11, houseY + 34);
      ctx.bezierCurveTo(
        width * 0.46 + parallaxX * 12,
        houseY + 90,
        width * 0.54 + parallaxX * 14,
        height * 0.88,
        width * 0.52 + parallaxX * 18,
        height + 10
      );
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Path inner texture
      ctx.strokeStyle = 'rgba(140, 103, 33, 0.4)';
      ctx.lineWidth = 1.2;
      for (let s = 0; s < 12; s++) {
        const py = houseY + 45 + s * ((height - houseY) / 13);
        const px = width * 0.47 + Math.sin(s * 0.8) * 16 + parallaxX * 14;
        ctx.beginPath();
        ctx.moveTo(px - 3, py);
        ctx.lineTo(px + 4, py + 1);
        ctx.stroke();
      }

      // Grass marks with gentle low-amplitude wind sway
      ctx.strokeStyle = '#4e621d';
      ctx.lineWidth = 1.8;
      ctx.lineCap = 'round';
      grassMarks.forEach((gm) => {
        const gx = gm.xRatio * width + parallaxX * 10;
        const gy = horizonY + gm.yOffset;
        if (gy < height + 20 && gy > horizonY) {
          const sway = prefersReducedMotion ? 0 : Math.sin(timeSec * 1.4 + gm.phase) * 0.08;
          const a1 = gm.angle + sway;
          const a2 = gm.angle + 0.3 + sway * 1.1;
          ctx.beginPath();
          ctx.moveTo(gx, gy);
          ctx.lineTo(gx + Math.sin(a1) * gm.len, gy - Math.cos(a1) * gm.len);
          ctx.moveTo(gx + 3, gy);
          ctx.lineTo(gx + 3 + Math.sin(a2) * (gm.len * 0.8), gy - Math.cos(a2) * (gm.len * 0.8));
          ctx.stroke();
        }
      });

      ctx.restore();
      return { houseX, houseY };
    };

    // Draw Country Cottage House & Mid-Hill Village using uploaded pixel-art houses sheet
    const drawHouse = (hx: number, hy: number, parallaxX: number = 0) => {
      // Mid-hill companion houses on left & right rolling hills
      drawPixelHouseSprite(width * 0.31 + parallaxX * 9, hy + 4, 62, 8);
      drawPixelHouseSprite(width * 0.69 + parallaxX * 9, hy - 8, 56, 7);

      // Foreground Hero House at top of winding country lane (house #2 terracotta roof farmhouse)
      const groundY = hy + 68;
      if (drawPixelHouseSprite(hx, groundY, 96, 2)) {
        return;
      }

      // Minimal geometric fallback if houses sprite has not finished loading yet
      ctx.save();
      ctx.translate(hx, hy);

      const houseW = 76;
      const houseH = 68;
      const roofH = 34;

      ctx.strokeStyle = '#232b28';
      ctx.lineWidth = 2.4;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      // 1. House Body (Two-story pink cottage)
      ctx.fillStyle = '#f0789a';
      ctx.fillRect(-houseW / 2, 0, houseW, houseH);
      ctx.strokeRect(-houseW / 2, 0, houseW, houseH);

      // Mid-floor dividing line
      ctx.beginPath();
      ctx.moveTo(-houseW / 2, houseH * 0.5);
      ctx.lineTo(houseW / 2, houseH * 0.5);
      ctx.stroke();

      // 2. Pitched Gable Roof (NO chimney!)
      ctx.fillStyle = '#c73a62';
      ctx.beginPath();
      ctx.moveTo(-houseW / 2 - 8, 0);
      ctx.lineTo(0, -roofH);
      ctx.lineTo(houseW / 2 + 8, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Roof dormer window in center attic
      const dormerW = 16;
      const dormerH = 15;
      const dormerX = -dormerW / 2;
      const dormerY = -roofH * 0.58;

      ctx.fillStyle = '#f0789a';
      ctx.fillRect(dormerX, dormerY, dormerW, dormerH);
      ctx.strokeRect(dormerX, dormerY, dormerW, dormerH);

      // Dormer pitched cap
      ctx.fillStyle = '#c73a62';
      ctx.beginPath();
      ctx.moveTo(dormerX - 2, dormerY);
      ctx.lineTo(0, dormerY - 8);
      ctx.lineTo(dormerX + dormerW + 2, dormerY);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Dormer glass
      ctx.fillStyle = '#fff3b0';
      ctx.fillRect(dormerX + 3, dormerY + 3, dormerW - 6, dormerH - 5);
      ctx.strokeRect(dormerX + 3, dormerY + 3, dormerW - 6, dormerH - 5);

      // 3. Windows with Dark Shutters
      const drawWindow = (wx: number, wy: number) => {
        const winW = 13;
        const winH = 16;
        const shutterW = 4.5;

        ctx.fillStyle = '#fff4bd';
        ctx.fillRect(wx - winW / 2, wy - winH / 2, winW, winH);
        ctx.strokeRect(wx - winW / 2, wy - winH / 2, winW, winH);

        // Window grid mullions
        ctx.beginPath();
        ctx.moveTo(wx, wy - winH / 2);
        ctx.lineTo(wx, wy + winH / 2);
        ctx.moveTo(wx - winW / 2, wy);
        ctx.lineTo(wx + winW / 2, wy);
        ctx.stroke();

        // Dark shutters on sides
        ctx.fillStyle = '#232b28';
        ctx.fillRect(wx - winW / 2 - shutterW - 1, wy - winH / 2, shutterW, winH);
        ctx.strokeRect(wx - winW / 2 - shutterW - 1, wy - winH / 2, shutterW, winH);
        ctx.fillRect(wx + winW / 2 + 1, wy - winH / 2, shutterW, winH);
        ctx.strokeRect(wx + winW / 2 + 1, wy - winH / 2, shutterW, winH);
      };

      // Upper floor windows
      drawWindow(-houseW * 0.28, houseH * 0.26);
      drawWindow(0, houseH * 0.26);
      drawWindow(houseW * 0.28, houseH * 0.26);

      // Lower floor windows
      drawWindow(-houseW * 0.28, houseH * 0.74);
      drawWindow(houseW * 0.28, houseH * 0.74);

      // 4. Front Entrance Door
      const doorW = 15;
      const doorH = 24;
      const doorX = -doorW / 2;
      const doorY = houseH - doorH;

      ctx.fillStyle = '#5c2d38';
      ctx.fillRect(doorX, doorY, doorW, doorH);
      ctx.strokeRect(doorX, doorY, doorW, doorH);

      // Door panels
      ctx.fillStyle = '#7a3e4c';
      ctx.fillRect(doorX + 2.5, doorY + 3, doorW - 5, doorH * 0.42);
      ctx.fillRect(doorX + 2.5, doorY + doorH * 0.52, doorW - 5, doorH * 0.4);
      ctx.strokeRect(doorX + 2.5, doorY + 3, doorW - 5, doorH * 0.42);
      ctx.strokeRect(doorX + 2.5, doorY + doorH * 0.52, doorW - 5, doorH * 0.4);

      // Brass door knob
      ctx.fillStyle = '#ffd166';
      ctx.beginPath();
      ctx.arc(doorX + doorW - 3.5, doorY + doorH * 0.54, 1.4, 0, Math.PI * 2);
      ctx.fill();

      // Stone entry doorstep
      ctx.fillStyle = '#d5c4a1';
      ctx.fillRect(doorX - 3, houseH, doorW + 6, 4.5);
      ctx.strokeRect(doorX - 3, houseH, doorW + 6, 4.5);

      ctx.restore();
    };

    // Draw Expanding Wind/Acoustic Disturbance Ripples
    const drawRipples = () => {
      ctx.save();
      const ripples = ripplesRef.current;
      for (let i = ripples.length - 1; i >= 0; i--) {
        const rip = ripples[i];
        rip.radius += 5.5;
        rip.opacity *= 0.94;

        ctx.strokeStyle = `rgba(255, 255, 255, ${rip.opacity * 0.55})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(rip.x, rip.y, rip.radius, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = `rgba(28, 36, 33, ${rip.opacity * 0.35})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(rip.x, rip.y, Math.max(0, rip.radius - 8), 0, Math.PI * 2);
        ctx.stroke();

        if (rip.radius > rip.maxRadius || rip.opacity < 0.02) {
          ripples.splice(i, 1);
        }
      }
      ctx.restore();
    };

    // --------------------------------------------------------------------------------
    // 60FPS REYNOLDS BOIDS SIMULATION & ANIMATION LOOP
    // --------------------------------------------------------------------------------
    const render = (nowMs: number = performance.now()) => {
      const timeSec = nowMs * 0.001;
      if (!prefersReducedMotion) {
        mouseRef.current.x += (mouseRef.current.targetX - mouseRef.current.x) * 0.08;
        mouseRef.current.y += (mouseRef.current.targetY - mouseRef.current.y) * 0.08;
      }

      const pX = prefersReducedMotion ? 0 : (mouseRef.current.x / width - 0.5) * 20;
      const pY = prefersReducedMotion ? 0 : (mouseRef.current.y / height - 0.5) * 12;

      ctx.clearRect(0, 0, width, height);

      // 1. Sky & Golden-Yellow Horizon
      drawSky();

      // 2. Fully White Smooth Clouds (slow 30-60s cross-viewport cycles)
      clouds.forEach((cloud) => {
        if (!prefersReducedMotion) {
          cloud.x += cloud.speed * 0.65;
          cloud.driftY += 0.008;
          if (cloud.x > width + 300) cloud.x = -300;
        }
        drawCloud(cloud, pX);
      });

      // 3. Shockwave Ripples
      if (!prefersReducedMotion) {
        drawRipples();
      }

      // 4. Craig Reynolds Flying Bird Flock Boids (9-Frame Sprite Animation)
      const sortedBoids = [...boidsRef.current].sort((a, b) => a.zDepth - b.zDepth);
      sortedBoids.forEach((boid) => {
        if (!prefersReducedMotion) {
          boid.update(
            boidsRef.current,
            width,
            height,
            mouseRef.current.x,
            mouseRef.current.y,
            mouseRef.current.hasPointer,
            ripplesRef.current,
            timeSec
          );
        }
        boid.draw(ctx, spriteFrames, spriteFailed);
      });

      // 5. Rolling Green Fields, Distant Landscape & Winding Path
      const { houseX, houseY } = drawFields(pX, pY, timeSec);

      // 6. Pixel-Art Foreground & Village Houses
      drawHouse(houseX, houseY, pX);

      // 7. Subtle Procedural Archival Paper Grain
      if (grainPattern) {
        ctx.fillStyle = grainPattern;
        ctx.fillRect(0, 0, width, height);
      }

      if (!prefersReducedMotion) {
        animId = requestAnimationFrame(render);
      }
    };

    render();

    const handleMotionChange = (e: MediaQueryListEvent) => {
      prefersReducedMotion = e.matches;
      if (prefersReducedMotion && animId) {
        cancelAnimationFrame(animId);
        render();
      } else if (!prefersReducedMotion) {
        animId = requestAnimationFrame(render);
      }
    };
    motionQuery?.addEventListener?.('change', handleMotionChange);

    return () => {
      isDisposed = true;
      if (animId) cancelAnimationFrame(animId);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerleave', handlePointerLeave);
      window.removeEventListener('shramik-env-celebration', handleEnvCelebration);
      motionQuery?.removeEventListener?.('change', handleMotionChange);
    };
  }, [flockSize]);

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 pointer-events-none z-0 no-print"
      style={{ opacity, width: '100vw', height: '100vh' }}
      aria-hidden="true"
    />
  );
};

export default BoidsCanvas;
