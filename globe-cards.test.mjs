import test from 'node:test';
import assert from 'node:assert/strict';
import { RAD, unitVector, rotate } from './globe-math.mjs';
import { DESKTOP_SLOTS, MOBILE_SLOTS, pickSlotCities } from './globe-cards.mjs';

const WORLD_CITIES = [
  { id: 'honolulu', lat: 21.3069, lon: -157.8583 },
  { id: 'vancouver', lat: 49.2827, lon: -123.1207 },
  { id: 'sanfrancisco', lat: 37.7749, lon: -122.4194 },
  { id: 'mexicocity', lat: 19.4326, lon: -99.1332 },
  { id: 'newyork', lat: 40.7128, lon: -74.0060 },
  { id: 'lima', lat: -12.0464, lon: -77.0428 },
  { id: 'rio', lat: -22.9068, lon: -43.1729 },
  { id: 'patagonia', lat: -50.3379, lon: -72.2648 },
  { id: 'reykjavik', lat: 64.1466, lon: -21.9426 },
  { id: 'lisbon', lat: 38.7223, lon: -9.1393 },
  { id: 'london', lat: 51.5072, lon: -0.1276 },
  { id: 'barcelona', lat: 41.3874, lon: 2.1686 },
  { id: 'rome', lat: 41.9028, lon: 12.4964 },
  { id: 'split', lat: 43.5081, lon: 16.4402 },
  { id: 'santorini', lat: 36.3932, lon: 25.4615 },
  { id: 'marrakech', lat: 31.6295, lon: -7.9811 },
  { id: 'capetown', lat: -33.9249, lon: 18.4241 },
  { id: 'zanzibar', lat: -6.1659, lon: 39.2026 },
  { id: 'dubai', lat: 25.2048, lon: 55.2708 },
  { id: 'mumbai', lat: 19.0760, lon: 72.8777 },
  { id: 'bali', lat: -8.4095, lon: 115.1889 },
  { id: 'tokyo', lat: 35.6762, lon: 139.6503 },
  { id: 'sydney', lat: -33.8688, lon: 151.2093 },
  { id: 'queenstown', lat: -45.0312, lon: 168.6626 },
].map(c => ({ ...c, vec: unitVector(c.lat, c.lon) }));

function projectAt(rotationDeg, tilt = 0.24) {
  const rot = rotationDeg * RAD;
  return WORLD_CITIES.map(c => ({ id: c.id, ...rotate(c.vec, rot, tilt) }));
}

test('every longitude around the 360° globe fills all Desktop and Mobile slots with unique visible cities', () => {
  for (let deg = 0; deg < 360; deg += 30) {
    const projected = projectAt(deg);
    const byId = new Map(projected.map(p => [p.id, p]));

    const desktopPick = pickSlotCities(projected, DESKTOP_SLOTS);
    const desktopIds = Object.values(desktopPick);
    assert.equal(desktopIds.filter(Boolean).length, 3, `expected 3 desktop cities at ${deg}°`);
    assert.equal(new Set(desktopIds).size, 3, `expected unique desktop cities at ${deg}°`);
    for (const id of desktopIds) {
      assert.ok(byId.get(id).z > 0.06, `city ${id} should be on front hemisphere at ${deg}°`);
    }

    const mobilePick = pickSlotCities(projected, MOBILE_SLOTS);
    const mobileIds = Object.values(mobilePick);
    assert.equal(mobileIds.filter(Boolean).length, 2, `expected 2 mobile cities at ${deg}°`);
    assert.equal(new Set(mobileIds).size, 2, `expected unique mobile cities at ${deg}°`);
  }
});

test('rotating from Europe to Americas and Asia swaps the featured preview cities', () => {
  const europe = pickSlotCities(projectAt(-18), DESKTOP_SLOTS);
  const americas = pickSlotCities(projectAt(95), DESKTOP_SLOTS, europe);
  const asia = pickSlotCities(projectAt(-130), DESKTOP_SLOTS, americas);

  const euSet = new Set(Object.values(europe));
  const amSet = new Set(Object.values(americas));
  const asSet = new Set(Object.values(asia));

  assert.notDeepEqual([...euSet].sort(), [...amSet].sort());
  assert.notDeepEqual([...amSet].sort(), [...asSet].sort());
  assert.notDeepEqual([...euSet].sort(), [...asSet].sort());
});

test('hysteresis prevents flickering on tiny rotation nudges', () => {
  const initial = pickSlotCities(projectAt(-18), DESKTOP_SLOTS);
  const nudged = pickSlotCities(projectAt(-16), DESKTOP_SLOTS, initial);
  assert.deepEqual(nudged, initial);
});

test('locked city is prioritized in its closest slot when visible', () => {
  const projected = projectAt(-130);
  const picked = pickSlotCities(projected, DESKTOP_SLOTS, {}, { lockedCityId: 'tokyo' });
  assert.ok(Object.values(picked).includes('tokyo'));
});
