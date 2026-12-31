// Pure quadrant-based slot assignment for dynamic floating sunset preview cards.
// Keeps cards stable via hysteresis stickiness while swapping smoothly as the globe rotates.

export const DESKTOP_SLOTS = [
  { id: 'tl', idealX: -0.46, idealY: 0.44 },
  { id: 'mr', idealX: 0.48, idealY: 0.14 },
  { id: 'bl', idealX: -0.44, idealY: -0.44 },
];

export const MOBILE_SLOTS = [
  { id: 'tl', idealX: -0.38, idealY: 0.46 },
  { id: 'br', idealX: 0.36, idealY: -0.46 },
];

function slotCost(pin, slot, isCurrent, stickiness) {
  const dx = pin.x - slot.idealX;
  const dy = pin.y - slot.idealY;
  let cost = dx * dx + dy * dy - 0.18 * pin.z;

  // Discourage cross-hemisphere leader lines cutting across the middle of the globe.
  if (slot.idealX < -0.2 && pin.x > 0.25) cost += 0.45;
  if (slot.idealX > 0.2 && pin.x < -0.25) cost += 0.45;

  if (isCurrent) cost -= stickiness;
  return cost;
}

export function pickSlotCities(projectedPins, slots, currentSlotMap = {}, options = {}) {
  const {
    enterZ = 0.24,
    keepZ = 0.12,
    stickiness = 0.28,
    lockedCityId = null,
  } = options;

  const result = {};
  const used = new Set();
  const remainingSlots = [...slots];

  // If the user explicitly clicked a city/pin, pin it into the nearest slot while visible.
  if (lockedCityId) {
    const lockedPin = projectedPins.find(p => p.id === lockedCityId && p.z > keepZ);
    if (lockedPin) {
      let bestSlotIdx = 0;
      let bestScore = Infinity;
      for (let i = 0; i < remainingSlots.length; i++) {
        const s = remainingSlots[i];
        const score = slotCost(lockedPin, s, currentSlotMap[s.id] === lockedCityId, 0);
        if (score < bestScore) {
          bestScore = score;
          bestSlotIdx = i;
        }
      }
      const chosenSlot = remainingSlots.splice(bestSlotIdx, 1)[0];
      result[chosenSlot.id] = lockedPin.id;
      used.add(lockedPin.id);
    }
  }

  for (const slot of remainingSlots) {
    const currentId = currentSlotMap[slot.id] ?? null;
    let bestPin = null;
    let bestCost = Infinity;

    for (const pin of projectedPins) {
      if (used.has(pin.id)) continue;
      const isCurrent = pin.id === currentId;
      const minZ = isCurrent ? keepZ : enterZ;
      if (pin.z <= minZ) continue;
      const cost = slotCost(pin, slot, isCurrent, stickiness);
      if (cost < bestCost) {
        bestCost = cost;
        bestPin = pin;
      }
    }

    // Fallback to any front-facing pin if the strict enterZ threshold found none.
    if (!bestPin) {
      for (const pin of projectedPins) {
        if (used.has(pin.id) || pin.z <= 0.06) continue;
        const cost = slotCost(pin, slot, false, 0);
        if (cost < bestCost) {
          bestCost = cost;
          bestPin = pin;
        }
      }
    }

    if (bestPin) {
      result[slot.id] = bestPin.id;
      used.add(bestPin.id);
    } else {
      result[slot.id] = null;
    }
  }

  return result;
}
