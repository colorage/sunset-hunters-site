(function (root) {
  'use strict';

  const DEFAULT_PHRASES = [
    'Stunning 😍',
    'Beautiful 🧡',
    'Gorgeous!',
    'Wow 🔥',
    'Breathtaking',
    'So pretty 🌅',
    'Magical ✨',
    'Unreal 😍',
    'Glorious',
    'Surreal',
    "That's gorgeous",
    'What a sky!',
    'Absolutely stunning',
    'Pure magic ✨',
    'Love this 🧡',
    'Wow wow wow',
    'Perfection 👌',
    'Amazing shot 📸',
    'Beautiful capture',
    'Incredible colours',
    'Those colours 😍',
    'Dreamy ☁️',
    'So peaceful',
    'Simply beautiful',
    'Gorgeous sky 🌅',
    'Lovely 💛',
    'Spectacular!',
    'Insane colours 🔥',
    'Just wow',
    "Chef's kiss 🤌",
    'Pretty sky 🧡',
    'Very beautiful',
    'Wow, stunning',
    'Beautiful light',
    'Golden ✨',
    'Love it 😍',
    'So beautiful 🥹',
    'Mesmerizing',
    'Magnificent',
    "Nature's art 🎨",
    'Majestic',
    'Heavenly ☁️',
    'Superb shot',
    'Love the colours',
    'Wonderful 🌅',
    'Postcard perfect',
    'Amazing 🙌',
    'Goosebumps ✨',
    'Nailed it 📸',
    'This is everything 😍',
  ];

  const api = {
    DEFAULT_PHRASES,
    OWN_USERNAME: 'sunsethunters.club',
    COOLDOWN_DAYS: 30,
    DAILY_GOAL: 10,
    STORAGE_KEY: 'shc_threads_state',
  };

  root.SHCPhrases = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
