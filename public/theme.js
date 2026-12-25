// Runs before the page is drawn, so a chosen theme never flashes the other one first.
(() => {
  const metas = [...document.querySelectorAll('meta[name=theme-color]')], own = metas.map((m) => m.content);
  window.applyTheme = () => {
    let t = ''; try { t = localStorage.getItem('business-tracker-theme') ?? ''; } catch { /* storage is blocked: follow the device */ }
    const i = ['light', 'dark'].indexOf(t);
    if (i < 0) delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
    metas.forEach((m, n) => { m.content = own[i < 0 ? n : i]; });
    return i < 0 ? '' : t;
  };
  window.applyTheme();
})();
