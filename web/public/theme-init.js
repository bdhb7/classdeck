// Applied before first paint to avoid a light flash in dark mode. External file because the app CSP forbids inline scripts.
(function () {
  try {
    var t = localStorage.getItem('cd.theme');
    var dark = t === 'dark' || (t !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', dark);
  } catch (e) {}
})();
