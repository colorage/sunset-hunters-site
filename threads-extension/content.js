(function () {
  'use strict';

  const P = globalThis.SHCPhrases;
  const L = globalThis.SHCLogic;
  if (!P || !L) return;

  const POST_BUTTON_RE = /^(post|апублікаваць|опубликовать|opublikuj)$/i;
  const INLINE_REPLY_BTN_RE = /^(reply|адказаць|ответить|odpowiedz)$/i;
  const REPLY_HEADING_RE = /^(reply|адказаць|ответ|odpowiedź)$/i;
  const NEW_THREAD_HEADING_RE = /^(new thread|новы трэд|новая ветка|nowy wątek)$/i;
  const ZERO_WIDTH_RE = /[\u200b\ufeff]/g;
  const CHIP_COUNT = 4;
  const FEED_CHIP_COUNT = 3;
  const REPLY_ICON_RE = /^(reply|адказаць|ответить|odpowiedz)$/i;
  const LIKE_ICON_RE = /^(like|unlike|падабаецца|нравится|lubię to!?)$/i;
  const SHARE_ICON_RE = /^(share|repost|падзяліцца|рэпост|поделиться|репост|udostępnij)$/i;

  let state = L.createDefaultState(P.DEFAULT_PHRASES);
  let scanTimer = null;
  let lastRecorded = { key: '', at: 0 };
  let lastFeedPick = null;
  const sendingBoxes = new WeakSet();
  const DRY_RUN = false;
  const FEED_PICK_TTL_MS = 15 * 60 * 1000;

  const mountedBars = new Set();
  const feedStrips = new Set();
  let feedSeq = 0;
  const barMeta = new WeakMap();
  const insertSeqs = new WeakMap();

  function getComposerText(textbox) {
    return (textbox.textContent || '').replace(ZERO_WIDTH_RE, '').trim();
  }

  function loadState() {
    return new Promise((resolve) => {
      chrome.storage.local.get([P.STORAGE_KEY], (result) => {
        if (result && result[P.STORAGE_KEY]) {
          state = L.normalizeState(result[P.STORAGE_KEY], P.DEFAULT_PHRASES);
          resolve(state);
        } else {
          state = L.createDefaultState(P.DEFAULT_PHRASES);
          chrome.storage.local.set({ [P.STORAGE_KEY]: state }, () => resolve(state));
        }
      });
    });
  }

  function saveState(next) {
    state = next;
    return new Promise((resolve) => {
      chrome.storage.local.set({ [P.STORAGE_KEY]: next }, resolve);
    });
  }

  function readPlaceholder(textbox) {
    const direct =
      textbox.getAttribute('aria-placeholder') ||
      textbox.getAttribute('data-placeholder') ||
      textbox.getAttribute('placeholder') ||
      textbox.getAttribute('aria-label') ||
      '';
    if (L.extractAuthorFromPlaceholder(direct)) return direct;

    // Threads sometimes places the visual placeholder in a sibling element.
    const parent = textbox.parentElement;
    if (parent) {
      for (const el of parent.querySelectorAll('[aria-hidden="true"], div, span')) {
        if (el === textbox || textbox.contains(el)) continue;
        const txt = (el.textContent || '').trim();
        if (txt && txt.length < 100 && L.extractAuthorFromPlaceholder(txt)) return txt;
      }
    }
    return direct;
  }

  function isReplyComposer(textbox) {
    const dialog = textbox.closest('[role="dialog"]');
    const placeholder = readPlaceholder(textbox);

    if (dialog) {
      const headings = [...dialog.querySelectorAll('h1, h2, [role="heading"]')];
      const headingTexts = headings.map((h) => (h.textContent || '').trim()).filter(Boolean);
      if (headingTexts.some((t) => NEW_THREAD_HEADING_RE.test(t))) return false;
      if (headingTexts.some((t) => REPLY_HEADING_RE.test(t))) return true;
      if (L.extractAuthorFromPlaceholder(placeholder)) return true;
      return false;
    }

    // Inline reply composer on a post page (/post/...)
    if (L.extractAuthorFromPlaceholder(placeholder)) return true;
    return false;
  }

  function resolveAuthor(textbox) {
    const fromPlaceholder = L.extractAuthorFromPlaceholder(readPlaceholder(textbox));
    if (fromPlaceholder) return fromPlaceholder;

    const dialog = textbox.closest('[role="dialog"]');
    if (dialog) {
      const links = dialog.querySelectorAll('a[href^="/@"]');
      for (const link of links) {
        const href = link.getAttribute('href') || '';
        const username = L.extractAuthorFromHref(href);
        if (username && username !== P.OWN_USERNAME) return username;
      }
    }

    const fromUrl = L.extractAuthorFromHref(location.pathname);
    if (fromUrl) return fromUrl;
    return null;
  }

  function findDialogFooter(dialog) {
    const buttons = [...dialog.querySelectorAll('button, [role="button"]')];
    const postBtn = buttons.find((btn) => POST_BUTTON_RE.test((btn.textContent || '').trim()));
    if (!postBtn) return null;

    let node = postBtn;
    while (node.parentElement && node.parentElement !== dialog) {
      const parent = node.parentElement;
      const rect = parent.getBoundingClientRect();
      if (rect.width >= 320 && rect.height >= 40 && rect.height <= 96) {
        return { postBtn, footer: parent };
      }
      node = parent;
    }
    return { postBtn, footer: postBtn.parentElement };
  }

  function findInlineAnchor(textbox) {
    let node = textbox;
    let best = null;
    while (node.parentElement && node.parentElement !== document.body) {
      const parent = node.parentElement;
      const rect = parent.getBoundingClientRect();
      if (rect.width >= 420 && rect.height >= 36 && rect.height <= 140) {
        best = parent;
        if (parent.querySelector('button, [role="button"]')) {
          // Stop at the first full-width composer pill row containing media/expand controls.
          const buttons = parent.querySelectorAll('button, [role="button"]').length;
          if (buttons >= 2) break;
        }
      }
      if (rect.height > 180) break;
      node = parent;
    }
    return best || textbox.parentElement;
  }

  function selectAllInside(textbox) {
    textbox.focus();
    const sel = window.getSelection();
    if (!sel) return;
    const range = document.createRange();
    range.selectNodeContents(textbox);
    sel.removeAllRanges();
    sel.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  }

  function insertViaPaste(textbox, text) {
    try {
      const dt = new DataTransfer();
      dt.setData('text/plain', text);
      const evt = new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: dt,
      });
      textbox.dispatchEvent(evt);
    } catch {
      // DataTransfer/ClipboardEvent unavailable; fallback runs if textbox stays empty.
    }
  }

  function insertIntoLexical(textbox, text) {
    const seq = (insertSeqs.get(textbox) || 0) + 1;
    insertSeqs.set(textbox, seq);
    const isStale = () => insertSeqs.get(textbox) !== seq || !textbox.isConnected;

    textbox.focus();
    const existing = getComposerText(textbox);

    if (!existing) {
      insertViaPaste(textbox, text);
      setTimeout(() => {
        if (isStale() || getComposerText(textbox)) return;
        textbox.focus();
        try {
          document.execCommand('insertText', false, text);
        } catch {
          // Never mutate raw DOM textContent inside Lexical.
        }
      }, 60);
      return;
    }

    // Wait for Lexical to sync its internal selection from the DOM range before pasting.
    selectAllInside(textbox);
    setTimeout(() => {
      if (isStale()) return;
      textbox.focus();
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !textbox.contains(sel.anchorNode)) {
        selectAllInside(textbox);
      }
      insertViaPaste(textbox, text);

      setTimeout(() => {
        if (isStale()) return;
        const after = getComposerText(textbox);
        if (after === text) return;
        if (!after) {
          textbox.focus();
          try {
            document.execCommand('insertText', false, text);
          } catch {
            // Skip DOM fallback inside Lexical.
          }
          return;
        }
        // If paste did not replace the previous selection, clear via Lexical beforeinput and paste once more.
        selectAllInside(textbox);
        setTimeout(() => {
          if (isStale()) return;
          try {
            textbox.dispatchEvent(
              new InputEvent('beforeinput', {
                bubbles: true,
                cancelable: true,
                inputType: 'deleteContentBackward',
              }),
            );
          } catch {
            // Ignore.
          }
          setTimeout(() => {
            if (isStale()) return;
            if (!getComposerText(textbox)) {
              insertViaPaste(textbox, text);
            }
          }, 30);
        }, 35);
      }, 60);
    }, 45);
  }

  function formatDaysAgo(days) {
    if (days <= 0) return 'сёння';
    return `${days} дз. таму`;
  }

  function renderBar(meta) {
    const { bar, textbox } = meta;
    const author = resolveAuthor(textbox);
    meta.author = author;
    const info = L.authorCooldownInfo(state, author);
    const count = L.todayCount(state);

    const header = bar.querySelector('.shc-bar-header');
    header.replaceChildren();

    const title = document.createElement('span');
    title.className = 'shc-title';
    title.textContent = '🌅 Кампліменты';

    const counter = document.createElement('span');
    counter.className = 'shc-counter';
    counter.textContent = `Сёння: ${count} / ${state.dailyGoal}`;

    header.append(title, counter);

    if (info.isOwn) {
      const badge = document.createElement('span');
      badge.className = 'shc-pill shc-pill-warn';
      badge.textContent = 'Гэта свой допіс';
      header.append(badge);
    } else if (info.onCooldown) {
      const badge = document.createElement('span');
      badge.className = 'shc-pill shc-pill-warn';
      badge.textContent = `Ужо адказвалі @${info.username} (${formatDaysAgo(info.daysAgo)})`;
      if (info.lastPhrase) {
        badge.title = `Апошні камплімент: ${info.lastPhrase}`;
      }
      header.append(badge);
    } else if (info.username) {
      const badge = document.createElement('span');
      badge.className = 'shc-pill shc-pill-author';
      badge.textContent = `@${info.username}`;
      header.append(badge);
    }

    const row = bar.querySelector('.shc-chips');
    row.replaceChildren();

    const suggestions = L.pickSuggestions(state, author, {
      count: CHIP_COUNT,
      exclude: meta.shown,
    });
    for (const text of suggestions) meta.shown.add(text);
    // Reset cycle once we have rotated through the entire pool.
    if (state.phrases.length > 0 && meta.shown.size >= state.phrases.length) {
      meta.shown = new Set(suggestions);
    }

    if (!suggestions.length) {
      const empty = document.createElement('span');
      empty.className = 'shc-empty';
      empty.textContent = 'Няма фраз — дадайце ў акне пашырэння';
      row.append(empty);
      return;
    }

    for (const phrase of suggestions) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'shc-chip';
      if (meta.activePhrase === phrase) chip.classList.add('shc-chip-active');
      chip.textContent = phrase;
      chip.addEventListener('mousedown', (e) => {
        e.preventDefault();
      });
      chip.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        meta.activePhrase = phrase;
        for (const el of row.querySelectorAll('.shc-chip')) {
          el.classList.toggle('shc-chip-active', el === chip);
        }
        if (sendingBoxes.has(textbox)) return;
        insertIntoLexical(textbox, phrase);
        const now = L.authorCooldownInfo(state, resolveAuthor(textbox));
        if (state.autoSend && !now.isOwn && !now.onCooldown) {
          sendWhenReady(textbox, phrase, { fromFeed: false });
        }
      });
      row.append(chip);
    }

    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'shc-chip shc-more';
    more.textContent = '↻ Іншыя';
    more.addEventListener('mousedown', (e) => {
      e.preventDefault();
    });
    more.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      renderBar(meta);
    });
    row.append(more);
  }

  function createBarElement(isInline) {
    const bar = document.createElement('div');
    bar.className = isInline ? 'shc-bar shc-bar-inline' : 'shc-bar shc-bar-dialog';
    bar.dataset.shcBar = 'true';

    const header = document.createElement('div');
    header.className = 'shc-bar-header';

    const chips = document.createElement('div');
    chips.className = 'shc-chips';

    bar.append(header, chips);
    return bar;
  }

  function mountBar(textbox) {
    if (barMeta.has(textbox)) {
      const existing = barMeta.get(textbox);
      if (existing.bar.isConnected) return;
      mountedBars.delete(existing.bar);
      barMeta.delete(textbox);
    }

    const dialog = textbox.closest('[role="dialog"]');
    const isInline = !dialog;
    const bar = createBarElement(isInline);

    if (dialog) {
      if (dialog.querySelector('[data-shc-bar="true"]')) return;
      const found = findDialogFooter(dialog);
      if (found && found.footer && found.footer.parentElement) {
        found.footer.parentElement.insertBefore(bar, found.footer);
      } else {
        dialog.append(bar);
      }
    } else {
      const anchor = findInlineAnchor(textbox);
      if (!anchor || !anchor.parentElement) return;
      const existingSibling = anchor.parentElement.querySelector(':scope > [data-shc-bar="true"]');
      if (existingSibling) return;
      anchor.parentElement.insertBefore(bar, anchor.nextSibling);
    }

    const meta = {
      bar,
      textbox,
      dialog,
      author: null,
      shown: new Set(),
      activePhrase: null,
    };
    barMeta.set(textbox, meta);
    mountedBars.add(bar);
    bar._shcMeta = meta;
    renderBar(meta);
  }

  function refreshAllBars() {
    for (const bar of [...mountedBars]) {
      if (!bar.isConnected) {
        mountedBars.delete(bar);
        continue;
      }
      if (bar._shcMeta) {
        renderBar(bar._shcMeta);
      }
    }
  }

  function resolvePostId(textbox, author) {
    const cleanAuthor = L.normalizeUsername(author);
    if (!cleanAuthor) return null;
    const dialog = textbox.closest('[role="dialog"]');
    if (dialog) {
      for (const link of dialog.querySelectorAll('a[href*="/post/"]')) {
        const post = L.extractPostFromHref(link.getAttribute('href') || '');
        if (post && post.author === cleanAuthor) return post.postId;
      }
    } else {
      // The inline composer on /@user/post/ID replies to that post.
      const post = L.extractPostFromHref(location.pathname);
      if (post && post.author === cleanAuthor) return post.postId;
    }
    if (
      lastFeedPick &&
      lastFeedPick.author === cleanAuthor &&
      lastFeedPick.postId &&
      Date.now() - lastFeedPick.at < FEED_PICK_TTL_MS
    ) {
      return lastFeedPick.postId;
    }
    return null;
  }

  function recordIfValid(author, text, postId = null) {
    const cleanText = (text || '').replace(ZERO_WIDTH_RE, '').trim();
    const cleanAuthor = L.normalizeUsername(author);
    if (!cleanText || !cleanAuthor || cleanAuthor === P.OWN_USERNAME) return;

    const nowMs = Date.now();
    const key = `${cleanAuthor}|${cleanText}`;
    if (lastRecorded.key === key && nowMs - lastRecorded.at < 2000) return;
    lastRecorded = { key, at: nowMs };

    const next = L.recordSent(state, { author: cleanAuthor, text: cleanText, postId, nowMs });
    saveState(next).then(() => {
      refreshAllBars();
      refreshFeedStrips();
      scanFeedBadges();
    });
  }

  function isButtonEnabled(btn) {
    if (!btn) return false;
    if (btn.disabled) return false;
    if (btn.getAttribute('aria-disabled') === 'true') return false;
    return true;
  }

  function buttonLabel(btn) {
    const aria = btn.getAttribute('aria-label');
    if (aria && aria.trim()) return aria.trim();
    const text = (btn.textContent || '').trim();
    if (text) return text;
    const svg = btn.querySelector('svg[aria-label]');
    return svg ? (svg.getAttribute('aria-label') || '').trim() : '';
  }

  function findNearestInlineReplyTextbox(startEl, isReplyArrow) {
    let node = startEl.parentElement;
    let firstMatch = null;
    const maxDepth = isReplyArrow ? 5 : 12;
    for (let depth = 0; node && node !== document.body && depth < maxDepth; depth++) {
      // Never mistake a post's action row (Like/Reply/Repost/Share) for the inline send button.
      if (isReplyArrow && node.querySelector('svg[aria-label="Like"], svg[aria-label="Repost"], svg[aria-label="Share"]')) {
        return null;
      }
      const boxes = node.querySelectorAll('[contenteditable="true"][role="textbox"]');
      for (const box of boxes) {
        if (!isReplyComposer(box)) continue;
        if (getComposerText(box)) return box;
        if (!firstMatch) firstMatch = box;
      }
      node = node.parentElement;
    }
    return firstMatch;
  }

  function handleCaptureClick(event) {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const btn = target.closest('button, [role="button"]');
    if (!btn || !isButtonEnabled(btn)) return;

    const label = buttonLabel(btn);
    const dialog = btn.closest('[role="dialog"]');
    let textbox = null;
    if (dialog) {
      if (!POST_BUTTON_RE.test(label)) return;
      textbox = dialog.querySelector('[contenteditable="true"][role="textbox"]');
    } else {
      const isPost = POST_BUTTON_RE.test(label);
      const isReplyArrow = !isPost && INLINE_REPLY_BTN_RE.test(label);
      if (!isPost && !isReplyArrow) return;
      textbox = findNearestInlineReplyTextbox(btn, isReplyArrow);
    }
    if (!textbox || !isReplyComposer(textbox)) return;
    const author = resolveAuthor(textbox);
    const text = getComposerText(textbox);
    recordIfValid(author, text, resolvePostId(textbox, author));
  }

  function handleCaptureKeydown(event) {
    if (event.key !== 'Enter' || (!event.metaKey && !event.ctrlKey)) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const textbox = target.closest('[contenteditable="true"][role="textbox"]');
    if (!textbox || !isReplyComposer(textbox)) return;

    const author = resolveAuthor(textbox);
    const text = getComposerText(textbox);
    recordIfValid(author, text, resolvePostId(textbox, author));
  }

  function hasIcon(root, re) {
    for (const svg of root.querySelectorAll('svg')) {
      if (re.test(iconText(svg))) return true;
    }
    return false;
  }

  function findActionRow(replyBtn) {
    let node = replyBtn.parentElement;
    for (let depth = 0; node && node !== document.body && depth < 4; depth++) {
      if (hasIcon(node, LIKE_ICON_RE) && hasIcon(node, SHARE_ICON_RE)) return node;
      node = node.parentElement;
    }
    return null;
  }

  function iconText(svg) {
    const aria = (svg.getAttribute('aria-label') || '').trim();
    if (aria) return aria;
    const title = svg.querySelector('title');
    return title ? (title.textContent || '').trim() : '';
  }

  function countReplyIcons(root) {
    let n = 0;
    for (const svg of root.querySelectorAll('svg')) {
      if (REPLY_ICON_RE.test(iconText(svg))) n += 1;
    }
    return n;
  }

  function authorFromCard(node) {
    // Prefer the post permalink (/@user/post/ID); custom feeds may render the timestamp without it.
    const postLink = node.querySelector('a[href*="/post/"]');
    const fromPost = postLink ? L.extractAuthorFromHref(postLink.getAttribute('href') || '') : null;
    if (fromPost) return fromPost;
    for (const link of node.querySelectorAll('a[href^="/@"], a[href*="threads.com/@"], a[href*="threads.net/@"]')) {
      const username = L.extractAuthorFromHref(link.getAttribute('href') || '');
      if (!username) continue;
      const label = (link.textContent || '').trim().replace(/^@/, '').toLowerCase();
      if (label === username) return username;
    }
    return null;
  }

  function findCardInfo(actionRow) {
    let node = actionRow.parentElement;
    for (let depth = 0; node && node !== document.body && depth < 10; depth++) {
      // Never climb past the card into the feed list holding several posts.
      if (countReplyIcons(node) > 1) return null;
      const author = authorFromCard(node);
      if (author) {
        // The whole post block: the widest ancestor that still holds only this post's actions.
        let top = node;
        while (top.parentElement && top.parentElement !== document.body && countReplyIcons(top.parentElement) === 1) {
          top = top.parentElement;
        }
        let postId = null;
        for (const link of top.querySelectorAll('a[href*="/post/"]')) {
          const post = L.extractPostFromHref(link.getAttribute('href') || '');
          if (post && post.author === author) {
            postId = post.postId;
            break;
          }
        }
        const timeEl = top.querySelector('time[datetime]');
        const postedAt = timeEl ? timeEl.getAttribute('datetime') : null;
        return { card: node, top, author, postId, postedAt };
      }
      node = node.parentElement;
    }
    return null;
  }

  function applyHidden(meta) {
    const replied = Boolean(state.hideReplied && meta.postId && L.isPostReplied(state, meta.postId));
    // Our own custom feeds (/custom_feed/...) show only posts from the last 24 hours.
    const stale = Boolean(
      state.recentOnly && L.isCustomFeedPath(location.pathname) && L.isOlderThan(meta.postedAt, L.DAY_MS),
    );
    const hide = replied || stale;
    if (!meta.top) return hide;
    if (hide) {
      if (meta.top.dataset.shcHidden !== 'true') meta.top.dataset.shcHidden = 'true';
    } else if (meta.top.dataset.shcHidden) {
      delete meta.top.dataset.shcHidden;
    }
    return hide;
  }

  function isFeedPage() {
    return !/\/post\//.test(location.pathname);
  }

  function stopAll(el) {
    for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick']) {
      el.addEventListener(type, (e) => {
        e.stopPropagation();
        if (type === 'mousedown' || type === 'pointerdown') e.preventDefault();
      });
    }
  }

  function findReplyTextboxFor(author) {
    // Feeds open a Reply dialog; custom feeds navigate to the post page with an inline composer.
    const boxes = [...document.querySelectorAll('[contenteditable="true"][role="textbox"]')]
      .filter((box) => !box.closest('[data-shc-bar="true"]') && isReplyComposer(box))
      .sort((a, b) => Number(!!b.closest('[role="dialog"]')) - Number(!!a.closest('[role="dialog"]')));
    for (const box of boxes) {
      const boxAuthor = resolveAuthor(box);
      if (!author || !boxAuthor || boxAuthor === author) return box;
    }
    return null;
  }

  function showToast(text, kind = 'ok') {
    let toast = document.getElementById('shc-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'shc-toast';
      toast.setAttribute('role', 'status');
      document.body.append(toast);
    }
    toast.textContent = text;
    toast.className = `shc-toast shc-toast-${kind}`;
    clearTimeout(toast._shcTimer);
    toast._shcTimer = setTimeout(() => toast.remove(), kind === 'error' ? 6000 : 3000);
  }

  function findSendButton(textbox) {
    const dialog = textbox.closest('[role="dialog"]');
    if (dialog) {
      const found = findDialogFooter(dialog);
      return found ? found.postBtn : null;
    }
    // Inline composer: the ↑ button sits inside the composer pill, below the post's action row.
    let node = textbox.parentElement;
    for (let depth = 0; node && node !== document.body && depth < 8; depth++) {
      if (hasIcon(node, LIKE_ICON_RE)) return null;
      for (const btn of node.querySelectorAll('button, [role="button"]')) {
        if (btn.closest('[data-shc-bar="true"], [data-shc-strip="true"]')) continue;
        const label = buttonLabel(btn);
        if (POST_BUTTON_RE.test(label) || INLINE_REPLY_BTN_RE.test(label)) return btn;
      }
      node = node.parentElement;
    }
    return null;
  }

  // Click Threads' own send button once the composer holds exactly this phrase.
  function sendWhenReady(textbox, phrase, { fromFeed }) {
    if (sendingBoxes.has(textbox)) return;
    sendingBoxes.add(textbox);
    const startPath = location.pathname;
    const started = Date.now();
    const fail = (msg) => {
      sendingBoxes.delete(textbox);
      showToast(`${msg}. Фраза засталася ў полі — можна адправіць уручную.`, 'error');
    };

    const tick = () => {
      if (!textbox.isConnected) return fail('Поле адказу знікла');
      if (Date.now() - started > 5000) return fail('Не ўдалося адправіць');
      const btn = findSendButton(textbox);
      if (getComposerText(textbox) !== phrase || !btn || !isButtonEnabled(btn)) {
        setTimeout(tick, 120);
        return;
      }

      const author = resolveAuthor(textbox);
      const info = L.authorCooldownInfo(state, author);
      if (info.isOwn || info.onCooldown) {
        sendingBoxes.delete(textbox);
        return;
      }
      const postId = resolvePostId(textbox, author);

      if (DRY_RUN) {
        btn.style.outline = '3px solid #0f0';
        sendingBoxes.delete(textbox);
        showToast(`DRY RUN: знайшоў кнопку «${buttonLabel(btn)}» для @${author} (${postId || 'no id'})`, 'ok');
        return;
      }

      btn.click();
      recordIfValid(author, phrase, postId);

      const sentAt = Date.now();
      const verify = () => {
        const cleared = !textbox.isConnected || !getComposerText(textbox);
        if (cleared) {
          sendingBoxes.delete(textbox);
          showToast(`✓ Адпраўлена @${author}: ${phrase}`, 'ok');
          // Back to the feed the chip was clicked in; the replied post is hidden there.
          if (fromFeed && location.pathname === startPath && L.extractPostFromHref(startPath)) {
            setTimeout(() => {
              if (location.pathname === startPath) history.back();
            }, 1200);
          }
          return;
        }
        if (Date.now() - sentAt > 8000) {
          sendingBoxes.delete(textbox);
          showToast('Threads не пацвердзіў адпраўку — праверце адказ', 'error');
          return;
        }
        setTimeout(verify, 150);
      };
      verify();
    };
    tick();
  }

  function openReplyAndInsert(meta, phrase) {
    const replyBtn = meta.replyBtn && meta.replyBtn.isConnected ? meta.replyBtn : null;
    if (!replyBtn) return;
    const already = findReplyTextboxFor(meta.author);
    if (!already) replyBtn.click();

    const started = Date.now();
    let attempts = 0;
    let stable = 0;
    const tick = () => {
      if (Date.now() - started > 8000) {
        if (state.autoSend) showToast('Не ўдалося адкрыць поле адказу — паспрабуйце яшчэ раз', 'error');
        return;
      }
      const box = findReplyTextboxFor(meta.author);
      if (!box) {
        setTimeout(tick, 100);
        return;
      }
      const current = getComposerText(box);
      if (current === phrase) {
        // Threads may remount the composer right after a fresh post page loads; wait until the text holds.
        stable += 1;
        if (state.autoSend && stable >= 2) {
          sendWhenReady(box, phrase, { fromFeed: true });
          return;
        }
        if (attempts < 4 && Date.now() - started < 2500) setTimeout(tick, 400);
        return;
      }
      stable = 0;
      // Leave anything the person typed themselves alone.
      if (current && attempts > 0) return;
      if (attempts >= 4) return;
      attempts += 1;
      setTimeout(() => insertIntoLexical(box, phrase), already && attempts === 1 ? 0 : 200);
      setTimeout(tick, 700);
    };
    tick();
  }

  function renderFeedStrip(meta) {
    const { strip, author } = meta;
    strip.replaceChildren();
    // Own posts get no chips, but still go through the same hiding rules.
    if (author === P.OWN_USERNAME) {
      strip.hidden = true;
      return;
    }

    const info = L.authorCooldownInfo(state, author);
    if (info.onCooldown) {
      strip.classList.add('shc-strip-muted');
      const note = document.createElement('span');
      note.className = 'shc-strip-note';
      note.textContent = `🌅 Ужо адказвалі @${info.username} ${formatDaysAgo(info.daysAgo)} · паўза яшчэ ${info.daysLeft} дз.`;
      if (info.lastPhrase) note.title = `Апошні камплімент: ${info.lastPhrase}`;
      strip.append(note);
      return;
    }
    strip.classList.remove('shc-strip-muted');

    const icon = document.createElement('span');
    icon.className = 'shc-strip-icon';
    icon.textContent = '🌅';
    icon.title = `Камплімент для @${author} · сёння ${L.todayCount(state)} / ${state.dailyGoal}`;
    strip.append(icon);

    const suggestions = L.pickSuggestions(state, author, {
      count: FEED_CHIP_COUNT,
      offset: meta.offset,
    });
    for (const phrase of suggestions) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'shc-chip shc-chip-sm';
      chip.textContent = phrase;
      chip.title = state.autoSend
        ? `Адправіць @${author}: ${phrase}`
        : 'Адкрыць адказ з гэтай фразай (адпраўка — уручную)';
      chip.addEventListener('click', (e) => {
        e.preventDefault();
        // One send per click: ignore repeated clicks while this one is in flight.
        if ((meta.busyUntil || 0) > Date.now()) return;
        meta.busyUntil = Date.now() + 8000;
        for (const el of strip.querySelectorAll('.shc-chip')) {
          el.classList.toggle('shc-chip-active', el === chip);
        }
        lastFeedPick = { author: meta.author, postId: meta.postId, at: Date.now() };
        openReplyAndInsert(meta, phrase);
      });
      strip.append(chip);
    }

    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'shc-chip shc-chip-sm shc-more';
    more.textContent = '↻';
    more.title = 'Іншыя фразы';
    more.addEventListener('click', (e) => {
      e.preventDefault();
      meta.offset += FEED_CHIP_COUNT;
      renderFeedStrip(meta);
    });
    strip.append(more);
  }

  function scanFeedStrips() {
    if (!isFeedPage()) return;
    for (const svg of document.querySelectorAll('svg')) {
      if (!REPLY_ICON_RE.test(iconText(svg))) continue;
      if (svg.closest('[role="dialog"], [data-shc-strip="true"], [data-shc-bar="true"]')) continue;
      const replyBtn = svg.closest('[role="button"], button');
      if (!replyBtn) continue;
      const actionRow = findActionRow(replyBtn);
      if (!actionRow) continue;
      // React may drop our strip on re-render; remount only when it is gone.
      if (actionRow._shcStrip && actionRow._shcStrip.strip.isConnected) {
        applyHidden(actionRow._shcStrip);
        continue;
      }
      const card = findCardInfo(actionRow);
      if (!card) continue;

      const strip = document.createElement('div');
      strip.className = 'shc-strip';
      strip.dataset.shcStrip = 'true';
      stopAll(strip);
      actionRow.insertAdjacentElement('afterend', strip);

      const meta = {
        strip,
        author: card.author,
        postId: card.postId,
        postedAt: card.postedAt,
        top: card.top,
        replyBtn,
        offset: actionRow._shcStrip ? actionRow._shcStrip.offset : feedSeq * FEED_CHIP_COUNT,
      };
      if (!actionRow._shcStrip) feedSeq += 1;
      actionRow._shcStrip = meta;
      strip._shcMeta = meta;
      feedStrips.add(strip);
      applyHidden(meta);
      renderFeedStrip(meta);
    }
  }

  function refreshFeedStrips() {
    for (const strip of [...feedStrips]) {
      if (!strip.isConnected) {
        feedStrips.delete(strip);
        continue;
      }
      applyHidden(strip._shcMeta);
      renderFeedStrip(strip._shcMeta);
    }
  }

  function scanComposers() {
    const boxes = document.querySelectorAll('[contenteditable="true"][role="textbox"]');
    for (const textbox of boxes) {
      if (textbox.closest('[data-shc-bar="true"]')) continue;
      if (!isReplyComposer(textbox)) continue;
      mountBar(textbox);
    }
  }

  function scanFeedBadges() {
    const links = document.querySelectorAll('a[href^="/@"]');
    for (const link of links) {
      if (link.closest('nav, header, aside, [role="dialog"], [data-shc-bar="true"]')) continue;
      const href = link.getAttribute('href') || '';
      if (href.includes('/post/')) continue;

      const username = L.extractAuthorFromHref(href);
      const nextEl = link.nextElementSibling;
      const hasBadge = nextEl && nextEl.dataset && nextEl.dataset.shcBadge === 'true';

      if (!username || username === P.OWN_USERNAME) {
        if (hasBadge) nextEl.remove();
        continue;
      }

      // Skip avatar-only links and links whose text doesn't look like the handle.
      const label = (link.textContent || '').trim().replace(/^@/, '').toLowerCase();
      if (label !== username) {
        if (hasBadge) nextEl.remove();
        continue;
      }

      const info = L.authorCooldownInfo(state, username);
      if (!info.onCooldown) {
        if (hasBadge) nextEl.remove();
        continue;
      }

      const text = `🌅 ${info.daysAgo}д`;
      const record = state.authors[username];
      const dateStr = record?.lastAt ? L.localDay(new Date(record.lastAt)) : '';
      const tip = info.lastPhrase
        ? `Ужо адказвалі ${dateStr}: ${info.lastPhrase}`
        : `Ужо адказвалі ${dateStr}`;

      if (hasBadge) {
        if (nextEl.textContent !== text) nextEl.textContent = text;
        if (nextEl.title !== tip) nextEl.title = tip;
      } else {
        const badge = document.createElement('span');
        badge.className = 'shc-feed-badge';
        badge.dataset.shcBadge = 'true';
        badge.textContent = text;
        badge.title = tip;
        link.insertAdjacentElement('afterend', badge);
      }
    }
  }

  function scan() {
    for (const bar of [...mountedBars]) {
      if (!bar.isConnected) mountedBars.delete(bar);
    }
    for (const strip of [...feedStrips]) {
      if (!strip.isConnected) feedStrips.delete(strip);
    }
    scanComposers();
    scanFeedStrips();
    scanFeedBadges();
  }

  function scheduleScan() {
    if (scanTimer) clearTimeout(scanTimer);
    scanTimer = setTimeout(() => {
      scanTimer = null;
      scan();
    }, 120);
  }

  async function init() {
    await loadState();
    scan();

    document.addEventListener('click', handleCaptureClick, true);
    document.addEventListener('keydown', handleCaptureKeydown, true);
    document.addEventListener('focusin', scheduleScan, true);

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local' || !changes[P.STORAGE_KEY]) return;
      state = L.normalizeState(changes[P.STORAGE_KEY].newValue, P.DEFAULT_PHRASES);
      refreshAllBars();
      refreshFeedStrips();
      scanFeedBadges();
    });

    const observer = new MutationObserver(scheduleScan);
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  init();
})();
