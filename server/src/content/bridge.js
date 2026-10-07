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

  var lastActivity = 0;
  function activity() {
    var now = Date.now();
    if (now - lastActivity < 250) return;
    lastActivity = now;
    send({ type: 'activity' });
  }
  window.addEventListener('mousemove', activity, { passive: true });
  window.addEventListener('pointerdown', activity, { passive: true });
  window.addEventListener('touchstart', activity, { passive: true });

  var cursorStyle = null;
  window.addEventListener('message', function (e) {
    if (e.source !== window.parent || !e.data || e.data.__classdeck !== 1) return;
    var d = e.data;
    if (d.type === 'focus') {
      window.focus();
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
