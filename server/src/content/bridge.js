/* ClassDeck bridge — injected at the top of every lesson page on the content origin.
 * Lessons run in a sandboxed iframe with an opaque origin, so this script:
 *  1. replaces localStorage/sessionStorage (which throw there) with in-memory versions;
 *  2. tells the presenter (parent window) about key presses and mouse activity;
 *  3. accepts a few harmless commands from the presenter (focus, hide cursor).
 * It holds no secrets: anything it sends is also visible to the lesson itself. */
(function () {
  'use strict';

  function MemoryStorage() {
    var data = new Map();
    var api = {
      getItem: function (k) { k = String(k); return data.has(k) ? data.get(k) : null; },
      setItem: function (k, v) { data.set(String(k), String(v)); },
      removeItem: function (k) { data.delete(String(k)); },
      clear: function () { data.clear(); },
      key: function (i) { return Array.from(data.keys())[i] ?? null; },
    };
    Object.defineProperty(api, 'length', { get: function () { return data.size; } });
    // Allow `localStorage.foo = 'bar'` style access as well.
    return new Proxy(api, {
      get: function (t, p) { return p in t ? t[p] : typeof p === 'string' ? t.getItem(p) ?? undefined : undefined; },
      set: function (t, p, v) { if (p in t) return false; t.setItem(p, v); return true; },
      deleteProperty: function (t, p) { t.removeItem(p); return true; },
    });
  }

  ['localStorage', 'sessionStorage'].forEach(function (name) {
    var works = false;
    try { works = !!window[name] && (window[name].getItem('__cd'), true); } catch (e) { works = false; }
    if (!works) {
      try { Object.defineProperty(window, name, { value: MemoryStorage(), configurable: true }); } catch (e) {}
    }
  });

  if (window.parent === window) return;

  function send(msg) {
    msg.__classdeck = 1;
    try { window.parent.postMessage(msg, '*'); } catch (e) {}
  }

  var FORWARD = { ArrowLeft: 1, ArrowRight: 1, ArrowUp: 1, ArrowDown: 1, PageUp: 1, PageDown: 1, ' ': 1, Escape: 1, Home: 1, End: 1, f: 1, F: 1, '+': 1, '=': 1, '-': 1, '0': 1 };
  window.addEventListener('keydown', function (e) {
    if (!FORWARD[e.key]) return;
    // Report after the lesson's own handlers ran, so the presenter knows whether the lesson used the key.
    setTimeout(function () {
      var t = e.target;
      var typing = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ''));
      send({ type: 'key', key: e.key, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey, handled: e.defaultPrevented || typing });
    }, 0);
  });

  // Pointer position (in this page's pixels) lets the presenter show its toolbars only when the
  // pointer reaches the top or bottom edge of the screen, even while it is over the lesson.
  // Throttled to one message per 60 ms, but the latest position is always sent once the pointer stops.
  var lastActivity = 0;
  var trailing = null;
  function activity(e) {
    var touch = e.type === 'touchstart';
    var p = touch && e.touches && e.touches[0] ? e.touches[0] : e;
    var msg = { type: 'activity', x: p.clientX, y: p.clientY, touch: touch };
    var wait = 60 - (Date.now() - lastActivity);
    if (touch || wait <= 0) {
      clearTimeout(trailing);
      trailing = null;
      lastActivity = Date.now();
      send(msg);
    } else {
      clearTimeout(trailing);
      trailing = setTimeout(function () {
        trailing = null;
        lastActivity = Date.now();
        send(msg);
      }, wait);
    }
  }
  window.addEventListener('mousemove', activity, { passive: true });
  window.addEventListener('pointerdown', activity, { passive: true });
  window.addEventListener('touchstart', activity, { passive: true });

  var shotLib = null;
  function loadScreenshotLib() {
    if (!shotLib) {
      shotLib = new Promise(function (resolve, reject) {
        var s = document.createElement('script');
        s.src = '/_cd/screenshot.js';
        s.onload = function () {
          var lib = window.modernScreenshot;
          lib && lib.domToJpeg ? resolve(lib) : reject(new Error('screenshot library unavailable'));
        };
        s.onerror = function () { reject(new Error('screenshot library failed to load')); };
        (document.head || document.documentElement).appendChild(s);
      });
    }
    return shotLib;
  }

  // Renders what is currently visible into a small JPEG for the lesson's cover image.
  // (Uses SVG foreignObject rather than a cloned iframe: nested iframes are cross-origin inside the sandbox.)
  // The library makes a hidden "__SANDBOX__" iframe to look up default styles. Inside our sandbox that iframe is
  // cross-origin, so reading its document throws. Reporting no contentWindow makes the library skip that
  // optimisation (it just keeps every computed style). Only active while a capture runs.
  function hideHelperFrames() {
    var desc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow');
    if (!desc || !desc.get) return function () {};
    Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
      configurable: true,
      get: function () { return String(this.id).indexOf('__SANDBOX__') === 0 ? null : desc.get.call(this); },
    });
    return function () {
      Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', desc);
      document.querySelectorAll('iframe[id^="__SANDBOX__"]').forEach(function (f) { f.remove(); });
    };
  }

  function capture(nonce, width) {
    var restore = function () {};
    loadScreenshotLib()
      .then(function (lib) {
        restore = hideHelperFrames();
        var w = window.innerWidth, h = window.innerHeight;
        var bg = getComputedStyle(document.body).backgroundColor;
        var htmlBg = getComputedStyle(document.documentElement).backgroundColor;
        var transparent = function (c) { return !c || c === 'transparent' || c === 'rgba(0, 0, 0, 0)'; };
        return lib.domToJpeg(document.documentElement, {
          width: w, height: h, scale: Math.min(1, width / w), quality: 0.8,
          backgroundColor: !transparent(htmlBg) ? htmlBg : !transparent(bg) ? bg : '#ffffff',
          style: { transform: 'translate(' + -window.scrollX + 'px,' + -window.scrollY + 'px)' },
          timeout: 4000,
        });
      })
      .then(function (dataUrl) {
        restore();
        send({ type: 'capture-result', nonce: nonce, dataUrl: dataUrl });
      })
      .catch(function (e) {
        restore();
        send({ type: 'capture-error', nonce: nonce, error: String(e && e.message || e) });
      });
  }

  var cursorStyle = null;
  window.addEventListener('message', function (e) {
    if (e.source !== window.parent || !e.data || e.data.__classdeck !== 1) return;
    var d = e.data;
    if (d.type === 'focus') {
      window.focus();
    } else if (d.type === 'capture') {
      capture(String(d.nonce), Math.min(1280, Math.max(160, Number(d.width) || 640)));
    } else if (d.type === 'cursor') {
      if (d.hidden && !cursorStyle) {
        cursorStyle = document.createElement('style');
        cursorStyle.textContent = '*, *::before, *::after { cursor: none !important; }';
        (document.head || document.documentElement).appendChild(cursorStyle);
      } else if (!d.hidden && cursorStyle) {
        cursorStyle.remove();
        cursorStyle = null;
      }
    }
  });

  send({ type: 'ready' });
})();
