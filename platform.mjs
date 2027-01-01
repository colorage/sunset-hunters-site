// Pure browser OS / store priority detection (no DOM dependencies).

export const STORE_URLS = {
  ios: 'https://apps.apple.com/app/sunset-hunters/id6755496827',
  android: 'https://play.google.com/store/apps/details?id=club.sunsethunters.app',
};

export function detectPlatform(env = {}) {
  const ua = String(env.userAgent || '');
  const plat = String(env.userAgentDataPlatform || env.platform || '');
  const touchPoints = Number(env.maxTouchPoints || 0);

  if (/android/i.test(plat) || /android/i.test(ua)) {
    return { os: 'android', priorityStore: 'android', mobileStore: 'android' };
  }

  const isIOS = /iphone|ipad|ipod/i.test(ua)
    || /iphone|ipad|ipod/i.test(plat)
    || (touchPoints > 1 && /mac/i.test(plat || ua));

  if (isIOS) {
    return { os: 'ios', priorityStore: 'ios', mobileStore: 'ios' };
  }

  if (/mac/i.test(plat) || /macintosh|mac os x/i.test(ua)) {
    return { os: 'ios', priorityStore: 'ios', mobileStore: null };
  }

  return { os: 'other', priorityStore: 'ios', mobileStore: null };
}
