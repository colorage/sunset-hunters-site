import test from 'node:test';
import assert from 'node:assert/strict';
import { detectPlatform } from './platform.mjs';

test('Android browsers prioritize Google Play on both phone and tablet', () => {
  const chromeAndroid = detectPlatform({
    userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36',
    userAgentDataPlatform: 'Android',
  });
  assert.deepEqual(chromeAndroid, { os: 'android', priorityStore: 'android', mobileStore: 'android' });

  const firefoxAndroid = detectPlatform({
    userAgent: 'Mozilla/5.0 (Android 14; Mobile; rv:132.0) Gecko/132.0 Firefox/132.0',
  });
  assert.deepEqual(firefoxAndroid, { os: 'android', priorityStore: 'android', mobileStore: 'android' });
});

test('iPhone and iPad (including iPadOS reporting as Mac) prioritize App Store', () => {
  const iphone = detectPlatform({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
    maxTouchPoints: 5,
  });
  assert.deepEqual(iphone, { os: 'ios', priorityStore: 'ios', mobileStore: 'ios' });

  const ipadAsMac = detectPlatform({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15',
    platform: 'MacIntel',
    maxTouchPoints: 5,
  });
  assert.deepEqual(ipadAsMac, { os: 'ios', priorityStore: 'ios', mobileStore: 'ios' });
});

test('macOS desktop prioritizes App Store without overriding desktop nav scroll', () => {
  const mac = detectPlatform({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
    userAgentDataPlatform: 'macOS',
    maxTouchPoints: 0,
  });
  assert.deepEqual(mac, { os: 'ios', priorityStore: 'ios', mobileStore: null });
});

test('Windows and Linux default cleanly without forcing mobile store redirect', () => {
  const win = detectPlatform({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
    userAgentDataPlatform: 'Windows',
    maxTouchPoints: 0,
  });
  assert.deepEqual(win, { os: 'other', priorityStore: 'ios', mobileStore: null });
});
