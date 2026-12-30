import { TAU, RAD, solarPosition, unitVector, rotate, dot, terminatorPoints, landPoints } from './globe-math.mjs';

const canvas = document.getElementById('globe');
const stage = document.getElementById('globe-stage');
const leadersSvg = document.getElementById('globe-leaders');
const coordsEl = document.getElementById('coords');
const ctx = canvas.getContext('2d');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

const fallback = { lat: 52.2297, lon: 21.0122 };
let locationData = fallback;
let rotation = -0.32;
let tilt = 0.24;
let targetRotation = null;
let targetTilt = null;
let points = [];
let dragging = false;
let lastX = 0;
let lastY = 0;
let resumeAt = 0;
let previousFrame = 0;
let solarSecond = -1;
let sun;
let boundary;

// Featured sunset spots with real photos pinned directly onto the rotating 3D globe
const PHOTO_PINS = [
  { id: 'lisbon', lat: 38.7223, lon: -9.1393, src: 'assets/pin-lisbon.jpg', size: 0, card: true },
  { id: 'split', lat: 43.5081, lon: 16.4402, src: 'assets/pin-split.jpg', size: 0, card: true },
  { id: 'rio', lat: -22.9068, lon: -43.1729, src: 'assets/pin-rio.jpg', size: 0, card: true },
  { id: 'capetown', lat: -33.9249, lon: 18.4241, src: 'assets/pin-capetown.jpg', size: 15, card: true },
  { id: 'london', lat: 51.5072, lon: -0.1276, src: 'assets/pin-london.jpg', size: 14 },
  { id: 'barcelona', lat: 41.3874, lon: 2.1686, src: 'assets/pin-barcelona.jpg', size: 15 },
  { id: 'rome', lat: 41.9028, lon: 12.4964, src: 'assets/pin-rome.jpg', size: 13 },
  { id: 'athens', lat: 37.9838, lon: 23.7275, src: 'assets/pin-athens.jpg', size: 12 },
  { id: 'marrakech', lat: 31.6295, lon: -7.9811, src: 'assets/pin-marrakech.jpg', size: 15 },
  { id: 'reykjavik', lat: 64.1466, lon: -21.9426, src: 'assets/pin-reykjavik.jpg', size: 12 },
].map(pin => {
  const img = new Image();
  img.decoding = 'async';
  img.src = pin.src;
  return { ...pin, vec: unitVector(pin.lat, pin.lon), img };
});

// Pre-build SVG dashed leader lines & anchor halos for each floating Polaroid card
const SVG_NS = 'http://www.w3.org/2000/svg';
const cardBindings = Array.from(stage.querySelectorAll('.photo-card')).map(el => {
  const cityId = el.dataset.city;
  const pin = PHOTO_PINS.find(p => p.id === cityId);
  const line = document.createElementNS(SVG_NS, 'line');
  line.setAttribute('stroke', 'rgba(255, 206, 138, 0.72)');
  line.setAttribute('stroke-width', '1.25');
  line.setAttribute('stroke-dasharray', '3 4');
  const halo = document.createElementNS(SVG_NS, 'circle');
  halo.setAttribute('r', '8');
  halo.setAttribute('fill', 'rgba(255, 107, 53, 0.28)');
  halo.setAttribute('stroke', 'rgba(255, 206, 138, 0.88)');
  halo.setAttribute('stroke-width', '1');
  const core = document.createElementNS(SVG_NS, 'circle');
  core.setAttribute('r', '3.5');
  core.setAttribute('fill', '#ffc53d');
  leadersSvg.append(line, halo, core);

  // Clicking a card gently rotates the globe to bring that city front and center
  el.addEventListener('click', () => {
    if (!pin) return;
    targetRotation = -pin.lon * RAD;
    targetTilt = Math.max(-0.9, Math.min(0.9, pin.lat * RAD * 0.55));
    resumeAt = performance.now() + 5000;
  });

  return { el, pin, line, halo, core };
});

function size() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(rect.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

// Lightweight spherical lighting texture for day/night & twilight rim
const surface = document.createElement('canvas');
surface.width = surface.height = 160;
const surfaceCtx = surface.getContext('2d');
const surfaceImage = surfaceCtx.createImageData(160, 160);
const normals = [];
for (let y = 0; y < 160; y++) {
  for (let x = 0; x < 160; x++) {
    const nx = (x + 0.5 - 80) / 80;
    const ny = (80 - y - 0.5) / 80;
    const rr = nx * nx + ny * ny;
    if (rr <= 1) normals.push({ index: (y * 160 + x) * 4, x: nx, y: ny, z: Math.sqrt(1 - rr) });
  }
}

function lightSurface(viewSun) {
  const pixels = surfaceImage.data;
  for (const n of normals) {
    const light = dot(n, viewSun);
    const day = Math.max(0, Math.min(1, (light + 0.1) / 0.35));
    const twilight = Math.exp(-Math.pow(light / 0.085, 2));
    const rim = Math.pow(1 - n.z, 3);
    pixels[n.index] = 8 + day * 7 + twilight * 28 + rim * 5;
    pixels[n.index + 1] = 15 + day * 11 + twilight * 13 + rim * 11;
    pixels[n.index + 2] = 29 + day * 18 + twilight * 5 + rim * 24;
    pixels[n.index + 3] = 255;
  }
  surfaceCtx.putImageData(surfaceImage, 0, 0);
}

function terminatorPath(radius, cx, cy) {
  const path = new Path2D();
  let previous;
  for (const point of boundary) {
    const current = rotate(point, rotation, tilt);
    if (previous) {
      if ((previous.z >= 0) !== (current.z >= 0)) {
        const t = previous.z / (previous.z - current.z);
        const x = previous.x + (current.x - previous.x) * t;
        const y = previous.y + (current.y - previous.y) * t;
        if (previous.z >= 0) {
          path.lineTo(cx + x * radius, cy - y * radius);
        } else {
          path.moveTo(cx + x * radius, cy - y * radius);
          path.lineTo(cx + current.x * radius, cy - current.y * radius);
        }
      } else if (current.z >= 0) {
        path.lineTo(cx + current.x * radius, cy - current.y * radius);
      }
    } else if (current.z >= 0) {
      path.moveTo(cx + current.x * radius, cy - current.y * radius);
    }
    previous = current;
  }
  return path;
}

function drawCircularPhotoPins(radius, cx, cy) {
  const scaleFactor = radius / 265;
  const visible = [];
  for (const pin of PHOTO_PINS) {
    if (!pin.size) continue;
    const p = rotate(pin.vec, rotation, tilt);
    if (p.z <= 0.14) continue;
    visible.push({ pin, p });
  }
  // Draw back-to-front by depth
  visible.sort((a, b) => a.p.z - b.p.z);

  for (const { pin, p } of visible) {
    const x = cx + p.x * radius;
    const y = cy - p.y * radius;
    const depthAlpha = Math.min(1, (p.z - 0.14) / 0.28);
    const r = Math.max(8, pin.size * scaleFactor * (0.76 + 0.24 * p.z));

    ctx.save();
    ctx.globalAlpha = depthAlpha;
    ctx.shadowColor = 'rgba(255, 158, 56, 0.55)';
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fillStyle = '#1b142c';
    ctx.fill();
    ctx.shadowBlur = 0;

    if (pin.img.complete && pin.img.naturalWidth > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, r - 1.5, 0, TAU);
      ctx.clip();
      ctx.drawImage(pin.img, x - r, y - r, r * 2, r * 2);
      ctx.restore();
    }

    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.strokeStyle = '#ffc53d';
    ctx.lineWidth = Math.max(1.5, 2 * scaleFactor);
    ctx.stroke();
    ctx.restore();
  }
}

function updateLeaderLines(radius, cx, cy) {
  const stageRect = stage.getBoundingClientRect();
  const canvasRect = canvas.getBoundingClientRect();
  if (!stageRect.width || !canvasRect.width) return;

  const offsetX = canvasRect.left - stageRect.left;
  const offsetY = canvasRect.top - stageRect.top;

  for (const b of cardBindings) {
    if (!b.pin) continue;
    const cardRect = b.el.getBoundingClientRect();
    const isVisible = cardRect.width > 0 && cardRect.height > 0;
    if (!isVisible) {
      b.line.style.display = 'none';
      b.halo.style.display = 'none';
      b.core.style.display = 'none';
      continue;
    }

    const p = rotate(b.pin.vec, rotation, tilt);
    const front = p.z > 0.08;
    b.el.classList.toggle('is-far', !front);

    if (!front) {
      b.line.style.display = 'none';
      b.halo.style.display = 'none';
      b.core.style.display = 'none';
      continue;
    }

    const tx = offsetX + cx + p.x * radius;
    const ty = offsetY + cy - p.y * radius;

    // Anchor leader to nearest sensible edge of the card
    const cardCenterX = cardRect.left - stageRect.left + cardRect.width / 2;
    const cardCenterY = cardRect.top - stageRect.top + cardRect.height / 2;
    const sx = cardCenterX < tx
      ? (cardRect.right - stageRect.left - 8)
      : (cardRect.left - stageRect.left + 8);
    const sy = cardCenterY < ty
      ? (cardRect.bottom - stageRect.top - 10)
      : (cardRect.top - stageRect.top + 10);

    const alpha = Math.min(1, (p.z - 0.08) / 0.22);
    b.line.style.display = '';
    b.halo.style.display = '';
    b.core.style.display = '';
    b.line.setAttribute('x1', sx.toFixed(1));
    b.line.setAttribute('y1', sy.toFixed(1));
    b.line.setAttribute('x2', tx.toFixed(1));
    b.line.setAttribute('y2', ty.toFixed(1));
    b.line.style.opacity = alpha.toFixed(2);
    b.halo.setAttribute('cx', tx.toFixed(1));
    b.halo.setAttribute('cy', ty.toFixed(1));
    b.halo.style.opacity = alpha.toFixed(2);
    b.core.setAttribute('cx', tx.toFixed(1));
    b.core.setAttribute('cy', ty.toFixed(1));
    b.core.style.opacity = alpha.toFixed(2);
  }
}

function normalizeDelta(target, current) {
  let d = (target - current) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

function draw(timestamp) {
  const elapsed = previousFrame ? Math.min(timestamp - previousFrame, 50) : 0;
  previousFrame = timestamp;

  if (!document.hidden) {
    if (targetRotation !== null && !dragging) {
      const dr = normalizeDelta(targetRotation, rotation);
      const dt = (targetTilt ?? tilt) - tilt;
      rotation += dr * Math.min(1, elapsed * 0.006);
      tilt += dt * Math.min(1, elapsed * 0.006);
      if (Math.abs(dr) < 0.003 && Math.abs(dt) < 0.003) {
        targetRotation = null;
        targetTilt = null;
      }
    } else if (!dragging && !reducedMotion.matches && timestamp > resumeAt) {
      rotation += elapsed * 0.000032;
    }

    const now = new Date();
    const second = Math.floor(now.getTime() / 1000);
    if (second !== solarSecond) {
      solarSecond = second;
      sun = solarPosition(now).vector;
      boundary = terminatorPoints(sun);
    }

    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w > 0 && h > 0) {
      const cx = w / 2;
      const cy = h / 2;
      const radius = Math.min(w, h) * 0.43;

      ctx.clearRect(0, 0, w, h);

      // Soft blue atmospheric halo
      const halo = ctx.createRadialGradient(cx, cy, radius * 0.96, cx, cy, radius * 1.15);
      halo.addColorStop(0, 'rgba(89, 135, 220, 0.17)');
      halo.addColorStop(0.4, 'rgba(71, 116, 210, 0.05)');
      halo.addColorStop(1, 'rgba(71, 116, 210, 0)');
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, w, h);

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, TAU);
      ctx.clip();

      lightSurface(rotate(sun, rotation, tilt));
      ctx.drawImage(surface, cx - radius, cy - radius, radius * 2, radius * 2);

      // Continent dot matrix
      for (const point of points) {
        const p = rotate(point, rotation, tilt);
        if (p.z <= 0) continue;
        const light = dot(point, sun);
        const day = Math.max(0, Math.min(1, (light + 0.08) / 0.22));
        const twilight = Math.exp(-Math.pow(light / 0.075, 2));
        const r = Math.round(105 + day * 108 + twilight * 34);
        const g = Math.round(131 + day * 62 - twilight * 15);
        const b = Math.round(190 - day * 45 - twilight * 38);
        ctx.fillStyle = `rgba(${r},${g},${b},${0.5 + 0.5 * Math.sqrt(p.z)})`;
        const dotRadius = Math.max(0.7, radius * 0.0048) * (0.56 + 0.44 * Math.sqrt(p.z));
        ctx.beginPath();
        ctx.arc(cx + p.x * radius, cy - p.y * radius, dotRadius, 0, TAU);
        ctx.fill();
      }

      // Glowing golden solar terminator
      const path = terminatorPath(radius, cx, cy);
      ctx.lineCap = 'round';
      ctx.shadowColor = '#ff9842';
      ctx.shadowBlur = 12;
      ctx.strokeStyle = '#ffce8a';
      ctx.lineWidth = 1.4;
      ctx.stroke(path);
      ctx.shadowBlur = 0;

      // User's live blue location pin
      const pin = rotate(unitVector(locationData.lat, locationData.lon), rotation, tilt);
      if (pin.z > 0) {
        const x = cx + pin.x * radius;
        const y = cy - pin.y * radius;
        ctx.beginPath();
        ctx.arc(x, y, 9, 0, TAU);
        ctx.fillStyle = 'rgba(88, 166, 255, 0.16)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(125, 195, 255, 0.68)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, y, 3.5, 0, TAU);
        ctx.fillStyle = '#bce6ff';
        ctx.shadowColor = '#58a6ff';
        ctx.shadowBlur = 12;
        ctx.fill();
        ctx.shadowBlur = 0;
      }

      // Circular sunset photo pins on the 3D surface
      drawCircularPhotoPins(radius, cx, cy);

      ctx.restore();

      // Subtle sphere rim
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, TAU);
      ctx.strokeStyle = 'rgba(123, 164, 225, 0.2)';
      ctx.lineWidth = 0.85;
      ctx.stroke();

      updateLeaderLines(radius, cx, cy);
    }
  }
  requestAnimationFrame(draw);
}

function setCoords(data) {
  locationData = data;
  if (coordsEl) {
    coordsEl.textContent = `${Math.abs(data.lat).toFixed(4)}° ${data.lat >= 0 ? 'N' : 'S'} · ${Math.abs(data.lon).toFixed(4)}° ${data.lon >= 0 ? 'E' : 'W'}`;
  }
}

async function locate() {
  setCoords(fallback);
  try {
    const response = await fetch('https://ipapi.co/json/');
    if (!response.ok) return;
    const data = await response.json();
    if (Number.isFinite(data.latitude) && Number.isFinite(data.longitude)) {
      setCoords({ lat: data.latitude, lon: data.longitude });
    }
  } catch {
    // Keep fallback coordinates when IP geolocation is unavailable.
  }
}

canvas.addEventListener('pointerdown', event => {
  dragging = true;
  targetRotation = null;
  targetTilt = null;
  lastX = event.clientX;
  lastY = event.clientY;
  canvas.setPointerCapture(event.pointerId);
});

canvas.addEventListener('pointermove', event => {
  if (!dragging) return;
  rotation += (event.clientX - lastX) / 220;
  tilt = Math.max(-1.2, Math.min(1.2, tilt + (event.clientY - lastY) / 300));
  lastX = event.clientX;
  lastY = event.clientY;
});

function release() {
  dragging = false;
  resumeAt = performance.now() + 4000;
}
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('lostpointercapture', release);

canvas.addEventListener('keydown', event => {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
  event.preventDefault();
  targetRotation = null;
  targetTilt = null;
  if (event.key === 'ArrowLeft') rotation -= 0.12;
  if (event.key === 'ArrowRight') rotation += 0.12;
  if (event.key === 'ArrowUp') tilt = Math.min(1.2, tilt + 0.12);
  if (event.key === 'ArrowDown') tilt = Math.max(-1.2, tilt - 0.12);
  resumeAt = performance.now() + 4000;
});

window.addEventListener('resize', size);
size();
locate();
requestAnimationFrame(draw);

try {
  const response = await fetch('./land.geojson');
  if (!response.ok) throw new Error('Coastline data unavailable');
  points = landPoints(await response.json());
  canvas.dataset.landPoints = points.length;
} catch (error) {
  console.error(error);
}
