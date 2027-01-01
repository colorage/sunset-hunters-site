import { TAU, RAD, solarPosition, unitVector, rotate, dot, terminatorPoints, landPoints } from './globe-math.mjs';
import { DESKTOP_SLOTS, MOBILE_SLOTS, pickSlotCities } from './globe-cards.mjs';
import { STORE_URLS, detectPlatform } from './platform.mjs';

// Sync OS priority attribute and point mobile Get App CTA directly to the native store
const detectedPlatform = detectPlatform({
  userAgent: navigator.userAgent,
  platform: navigator.platform,
  userAgentDataPlatform: navigator.userAgentData?.platform,
  maxTouchPoints: navigator.maxTouchPoints,
});
document.documentElement.dataset.os = detectedPlatform.os;
if (detectedPlatform.mobileStore) {
  const mobileCta = document.querySelector('.nav-cta-mobile');
  if (mobileCta) {
    mobileCta.href = STORE_URLS[detectedPlatform.mobileStore];
    mobileCta.rel = 'noopener';
  }
}

const canvas = document.getElementById('globe');
const stage = document.getElementById('globe-stage');
const leadersSvg = document.getElementById('globe-leaders');
const coordsEl = document.getElementById('coords');
const widgetCityEl = document.getElementById('widget-city');
const widgetCountdownEl = document.getElementById('widget-countdown');
const ctx = canvas.getContext('2d');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const mobileQuery = matchMedia('(max-width: 640px)');

const fallback = { lat: 52.2297, lon: 21.0122, city: 'Warsaw' };
let locationData = fallback;
let rotation = -0.32;
let tilt = 0.24;
let targetRotation = null;
let targetTilt = null;
let points = [];
let dragging = false;
let dragMoved = false;
let pointerDownX = 0;
let pointerDownY = 0;
let lastX = 0;
let lastY = 0;
let resumeAt = 0;
let previousFrame = 0;
let solarSecond = -1;
let sun;
let boundary;

// 24 worldwide Unsplash-licensed sunset spots across every continent & longitude band (no Supabase)
const PHOTO_PINS = [
  { id: 'honolulu', label: 'Honolulu, US', rays: 214, lat: 21.3069, lon: -157.8583, src: 'assets/pin-honolulu.jpg', size: 14 },
  { id: 'vancouver', label: 'Vancouver, CA', rays: 176, lat: 49.2827, lon: -123.1207, src: 'assets/pin-vancouver.jpg', size: 13 },
  { id: 'sanfrancisco', label: 'San Francisco', rays: 268, lat: 37.7749, lon: -122.4194, src: 'assets/pin-sanfrancisco.jpg', size: 15 },
  { id: 'mexicocity', label: 'Mexico City', rays: 192, lat: 19.4326, lon: -99.1332, src: 'assets/pin-mexicocity.jpg', size: 14 },
  { id: 'newyork', label: 'New York, US', rays: 284, lat: 40.7128, lon: -74.0060, src: 'assets/pin-newyork.jpg', size: 15 },
  { id: 'lima', label: 'Lima, PE', rays: 158, lat: -12.0464, lon: -77.0428, src: 'assets/pin-lima.jpg', size: 13 },
  { id: 'rio', label: 'Rio, BR', rays: 164, lat: -22.9068, lon: -43.1729, src: 'assets/pin-rio.jpg', size: 15 },
  { id: 'patagonia', label: 'Patagonia, AR', rays: 205, lat: -50.3379, lon: -72.2648, src: 'assets/pin-patagonia.jpg', size: 13 },
  { id: 'reykjavik', label: 'Reykjavik, IS', rays: 147, lat: 64.1466, lon: -21.9426, src: 'assets/pin-reykjavik.jpg', size: 12 },
  { id: 'lisbon', label: 'Lisbon, PT', rays: 246, lat: 38.7223, lon: -9.1393, src: 'assets/pin-lisbon.jpg', size: 15 },
  { id: 'london', label: 'London, UK', rays: 183, lat: 51.5072, lon: -0.1276, src: 'assets/pin-london.jpg', size: 14 },
  { id: 'barcelona', label: 'Barcelona, ES', rays: 231, lat: 41.3874, lon: 2.1686, src: 'assets/pin-barcelona.jpg', size: 14 },
  { id: 'rome', label: 'Rome, IT', rays: 219, lat: 41.9028, lon: 12.4964, src: 'assets/pin-rome.jpg', size: 13 },
  { id: 'split', label: 'Split, HR', rays: 189, lat: 43.5081, lon: 16.4402, src: 'assets/pin-split.jpg', size: 14 },
  { id: 'santorini', label: 'Santorini, GR', rays: 294, lat: 36.3932, lon: 25.4615, src: 'assets/pin-santorini.jpg', size: 15 },
  { id: 'marrakech', label: 'Marrakech, MA', rays: 172, lat: 31.6295, lon: -7.9811, src: 'assets/pin-marrakech.jpg', size: 14 },
  { id: 'capetown', label: 'Cape Town', rays: 208, lat: -33.9249, lon: 18.4241, src: 'assets/pin-capetown.jpg', size: 15 },
  { id: 'zanzibar', label: 'Zanzibar, TZ', rays: 166, lat: -6.1659, lon: 39.2026, src: 'assets/pin-zanzibar.jpg', size: 14 },
  { id: 'dubai', label: 'Dubai, AE', rays: 241, lat: 25.2048, lon: 55.2708, src: 'assets/pin-dubai.jpg', size: 15 },
  { id: 'mumbai', label: 'Mumbai, IN', rays: 195, lat: 19.0760, lon: 72.8777, src: 'assets/pin-mumbai.jpg', size: 14 },
  { id: 'bali', label: 'Bali, ID', rays: 277, lat: -8.4095, lon: 115.1889, src: 'assets/pin-bali.jpg', size: 15 },
  { id: 'tokyo', label: 'Tokyo, JP', rays: 312, lat: 35.6762, lon: 139.6503, src: 'assets/pin-tokyo.jpg', size: 15 },
  { id: 'sydney', label: 'Sydney, AU', rays: 229, lat: -33.8688, lon: 151.2093, src: 'assets/pin-sydney.jpg', size: 15 },
  { id: 'queenstown', label: 'Queenstown', rays: 184, lat: -45.0312, lon: 168.6626, src: 'assets/pin-queenstown.jpg', size: 13 },
].map(pin => {
  const img = new Image();
  img.decoding = 'async';
  img.src = pin.src;
  return { ...pin, vec: unitVector(pin.lat, pin.lon), img };
});

const pinById = new Map(PHOTO_PINS.map(p => [p.id, p]));

// Bind each dynamic Polaroid slot element to its SVG leader line & crossfade layers
const SVG_NS = 'http://www.w3.org/2000/svg';
const slotBindings = new Map();
const currentSlotCities = {};
let lockedCityId = null;
let lockedUntil = 0;
let lastSlotEval = 0;
let visibleCanvasPins = [];

for (const el of stage.querySelectorAll('.photo-card[data-slot]')) {
  const slotId = el.dataset.slot;
  const media = el.querySelector('.photo-card-media');
  const imgBase = el.querySelector('.photo-img');
  const imgNext = el.querySelector('.photo-img-next');
  const meta = el.querySelector('.photo-card-meta');
  const cityEl = el.querySelector('.photo-card-city');
  const raysEl = el.querySelector('.photo-card-rays');

  const line = document.createElementNS(SVG_NS, 'line');
  line.setAttribute('stroke', 'rgba(255, 206, 138, 0.74)');
  line.setAttribute('stroke-width', '1.25');
  line.setAttribute('stroke-dasharray', '3 4');
  const halo = document.createElementNS(SVG_NS, 'circle');
  halo.setAttribute('r', '8');
  halo.setAttribute('fill', 'rgba(255, 107, 53, 0.28)');
  halo.setAttribute('stroke', 'rgba(255, 206, 138, 0.9)');
  halo.setAttribute('stroke-width', '1');
  const core = document.createElementNS(SVG_NS, 'circle');
  core.setAttribute('r', '3.5');
  core.setAttribute('fill', '#ffc53d');
  leadersSvg.append(line, halo, core);

  const binding = {
    slotId,
    el,
    media,
    imgBase,
    imgNext,
    meta,
    cityEl,
    raysEl,
    line,
    halo,
    core,
    cityId: el.dataset.city || null,
    fadeTimer: 0,
  };
  currentSlotCities[slotId] = binding.cityId;
  slotBindings.set(slotId, binding);

  el.addEventListener('click', () => {
    const pin = pinById.get(binding.cityId);
    if (pin) focusCity(pin);
  });
}

function focusCity(pin) {
  targetRotation = -pin.lon * RAD;
  targetTilt = Math.max(-0.9, Math.min(0.9, pin.lat * RAD * 0.55));
  lockedCityId = pin.id;
  lockedUntil = performance.now() + 5500;
  resumeAt = performance.now() + 5500;
  lastSlotEval = 0; // Promote immediately on next frame
}

function transitionSlotToCity(binding, pin) {
  if (!pin || binding.cityId === pin.id) return;
  binding.cityId = pin.id;
  binding.el.dataset.city = pin.id;
  binding.el.setAttribute('aria-label', `Focus globe on ${pin.label}`);
  currentSlotCities[binding.slotId] = pin.id;

  if (binding.fadeTimer) clearTimeout(binding.fadeTimer);

  // Instant crossfade when reduced-motion is on
  if (reducedMotion.matches) {
    binding.imgBase.src = pin.src;
    binding.imgBase.alt = `Sunset over ${pin.label}`;
    binding.cityEl.textContent = pin.label;
    binding.raysEl.textContent = `☀ ${pin.rays}`;
    return;
  }

  binding.imgNext.src = pin.src;
  binding.media.classList.remove('is-fading');
  binding.meta.classList.add('is-swapping');

  requestAnimationFrame(() => {
    binding.media.classList.add('is-fading');
    binding.cityEl.textContent = pin.label;
    binding.raysEl.textContent = `☀ ${pin.rays}`;
    binding.meta.classList.remove('is-swapping');
  });

  binding.fadeTimer = setTimeout(() => {
    binding.imgBase.src = pin.src;
    binding.imgBase.alt = `Sunset over ${pin.label}`;
    binding.media.classList.remove('is-fading');
    binding.fadeTimer = 0;
  }, 300);
}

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

function evaluateSlots(projectedPins, timestamp) {
  const activeSlots = mobileQuery.matches ? MOBILE_SLOTS : DESKTOP_SLOTS;
  const activeSlotIds = new Set(activeSlots.map(s => s.id));
  const projectedMap = new Map(projectedPins.map(p => [p.id, p]));

  if (lockedCityId && timestamp > lockedUntil) lockedCityId = null;

  // Trigger immediately if any active card's city rotated out of front view
  let urgent = false;
  for (const slot of activeSlots) {
    const cid = currentSlotCities[slot.id];
    const p = cid ? projectedMap.get(cid) : null;
    if (!p || p.z <= 0.14) {
      urgent = true;
      break;
    }
  }

  if (urgent || timestamp - lastSlotEval >= 380) {
    lastSlotEval = timestamp;
    const picked = pickSlotCities(projectedPins, activeSlots, currentSlotCities, { lockedCityId });
    for (const slot of activeSlots) {
      const nextId = picked[slot.id];
      const binding = slotBindings.get(slot.id);
      if (binding && nextId && nextId !== binding.cityId) {
        transitionSlotToCity(binding, pinById.get(nextId));
      }
    }
  }

  const activeFeaturedIds = new Set();
  for (const slotId of activeSlotIds) {
    const b = slotBindings.get(slotId);
    if (b?.cityId) activeFeaturedIds.add(b.cityId);
  }
  return { activeSlotIds, activeFeaturedIds, projectedMap };
}

function drawCircularPhotoPins(projectedPins, activeFeaturedIds, radius, cx, cy) {
  const scaleFactor = radius / 265;
  const visible = [];
  for (const p of projectedPins) {
    if (p.z <= 0.14) continue;
    // Skip circular thumbnail for cities currently expanded into active Polaroid cards
    // so their glowing amber anchor dot stays clean.
    if (activeFeaturedIds.has(p.id)) continue;
    visible.push(p);
  }
  visible.sort((a, b) => a.z - b.z);

  visibleCanvasPins = [];
  for (const p of visible) {
    const pin = p.pin;
    const x = cx + p.x * radius;
    const y = cy - p.y * radius;
    const depthAlpha = Math.min(1, (p.z - 0.14) / 0.28);
    const r = Math.max(8, pin.size * scaleFactor * (0.76 + 0.24 * p.z));
    visibleCanvasPins.push({ pin, x, y, r });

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

function updateLeaderLines(activeSlotIds, projectedMap, radius, cx, cy) {
  const stageRect = stage.getBoundingClientRect();
  const canvasRect = canvas.getBoundingClientRect();
  if (!stageRect.width || !canvasRect.width) return;

  const offsetX = canvasRect.left - stageRect.left;
  const offsetY = canvasRect.top - stageRect.top;

  for (const [slotId, b] of slotBindings) {
    const cardRect = b.el.getBoundingClientRect();
    const isVisible = activeSlotIds.has(slotId) && cardRect.width > 0 && cardRect.height > 0;
    const p = b.cityId ? projectedMap.get(b.cityId) : null;

    if (!isVisible || !p || p.z <= 0.08) {
      b.el.classList.toggle('is-far', Boolean(isVisible && (!p || p.z <= 0.08)));
      b.line.style.display = 'none';
      b.halo.style.display = 'none';
      b.core.style.display = 'none';
      continue;
    }

    b.el.classList.remove('is-far');
    const tx = offsetX + cx + p.x * radius;
    const ty = offsetY + cy - p.y * radius;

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
      rotation += elapsed * 0.000048;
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

      // Project all 24 worldwide cities once per frame
      const projectedPins = PHOTO_PINS.map(pin => {
        const p = rotate(pin.vec, rotation, tilt);
        return { id: pin.id, pin, x: p.x, y: p.y, z: p.z };
      });
      const { activeSlotIds, activeFeaturedIds, projectedMap } = evaluateSlots(projectedPins, timestamp);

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
      const userPin = rotate(unitVector(locationData.lat, locationData.lon), rotation, tilt);
      if (userPin.z > 0) {
        const x = cx + userPin.x * radius;
        const y = cy - userPin.y * radius;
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
      drawCircularPhotoPins(projectedPins, activeFeaturedIds, radius, cx, cy);

      ctx.restore();

      // Subtle sphere rim (highlights softly right on the sphere edge for keyboard focus only)
      const kbFocus = canvas.matches(':focus-visible') && !dragging;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, TAU);
      ctx.strokeStyle = kbFocus ? 'rgba(255, 206, 138, 0.65)' : 'rgba(123, 164, 225, 0.2)';
      ctx.lineWidth = kbFocus ? 1.75 : 0.85;
      ctx.stroke();

      updateLeaderLines(activeSlotIds, projectedMap, radius, cx, cy);
    }
  }
  requestAnimationFrame(draw);
}

function hitTestCanvasPin(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const mx = clientX - rect.left;
  const my = clientY - rect.top;
  for (let i = visibleCanvasPins.length - 1; i >= 0; i--) {
    const item = visibleCanvasPins[i];
    if (Math.hypot(mx - item.x, my - item.y) <= item.r + 5) return item.pin;
  }
  return null;
}

function setCoords(data) {
  locationData = data;
  if (coordsEl) {
    coordsEl.textContent = `${Math.abs(data.lat).toFixed(4)}° ${data.lat >= 0 ? 'N' : 'S'} · ${Math.abs(data.lon).toFixed(4)}° ${data.lon >= 0 ? 'E' : 'W'}`;
  }
  if (widgetCityEl && data.city) {
    widgetCityEl.textContent = data.city;
  }
}

async function locate() {
  setCoords(fallback);
  const providers = [
    async () => {
      const response = await fetch('https://ipapi.co/json/');
      if (!response.ok) return null;
      const data = await response.json();
      if (!Number.isFinite(data.latitude) || !Number.isFinite(data.longitude)) return null;
      return { lat: data.latitude, lon: data.longitude, city: data.city || fallback.city };
    },
    async () => {
      const response = await fetch('https://ipwho.is/');
      if (!response.ok) return null;
      const data = await response.json();
      if (!data.success || !Number.isFinite(data.latitude) || !Number.isFinite(data.longitude)) return null;
      return { lat: data.latitude, lon: data.longitude, city: data.city || fallback.city };
    },
  ];
  for (const fetchGeo of providers) {
    try {
      const result = await fetchGeo();
      if (result) {
        setCoords(result);
        return;
      }
    } catch {
      // Try next provider or keep fallback city/coordinates.
    }
  }
}

// Live 45-minute countdown widget — always starts at 45:00 on every page visit
const WIDGET_DURATION_SEC = 45 * 60;
const widgetStartMs = Date.now();
function tickWidgetCountdown() {
  if (!widgetCountdownEl) return;
  const elapsed = Math.floor((Date.now() - widgetStartMs) / 1000);
  const remaining = WIDGET_DURATION_SEC - (elapsed % (WIDGET_DURATION_SEC + 1));
  const mins = String(Math.floor(remaining / 60)).padStart(2, '0');
  const secs = String(remaining % 60).padStart(2, '0');
  widgetCountdownEl.textContent = `${mins}:${secs}`;
}
tickWidgetCountdown();
setInterval(tickWidgetCountdown, 1000);

canvas.addEventListener('pointerdown', event => {
  dragging = true;
  dragMoved = false;
  targetRotation = null;
  targetTilt = null;
  pointerDownX = lastX = event.clientX;
  pointerDownY = lastY = event.clientY;
  canvas.setPointerCapture(event.pointerId);
});

canvas.addEventListener('pointermove', event => {
  if (!dragging) {
    canvas.style.cursor = hitTestCanvasPin(event.clientX, event.clientY) ? 'pointer' : 'grab';
    return;
  }
  if (Math.hypot(event.clientX - pointerDownX, event.clientY - pointerDownY) > 6) {
    dragMoved = true;
  }
  rotation += (event.clientX - lastX) / 220;
  tilt = Math.max(-1.2, Math.min(1.2, tilt + (event.clientY - lastY) / 300));
  lastX = event.clientX;
  lastY = event.clientY;
});

function release(event) {
  if (dragging && !dragMoved && event?.type === 'pointerup') {
    const hit = hitTestCanvasPin(event.clientX, event.clientY);
    if (hit) focusCity(hit);
  }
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
  if (event.key === 'ArrowLeft') rotation -= 0.14;
  if (event.key === 'ArrowRight') rotation += 0.14;
  if (event.key === 'ArrowUp') tilt = Math.min(1.2, tilt + 0.14);
  if (event.key === 'ArrowDown') tilt = Math.max(-1.2, tilt - 0.14);
  resumeAt = performance.now() + 4000;
});

// Expose lightweight debug hook for automated hemisphere tests
window.__sunsetGlobe = {
  setView(rotDeg, tiltRad = 0.24) {
    targetRotation = null;
    targetTilt = null;
    lockedCityId = null;
    rotation = rotDeg * RAD;
    tilt = tiltRad;
    lastSlotEval = 0;
    resumeAt = performance.now() + 10000;
  },
  getSlots() {
    return { ...currentSlotCities };
  },
  pinCount: PHOTO_PINS.length,
};

window.addEventListener('resize', () => {
  size();
  lastSlotEval = 0;
});
mobileQuery.addEventListener('change', () => { lastSlotEval = 0; });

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
