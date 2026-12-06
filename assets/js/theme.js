(() => {
  const preferred = window.matchMedia('(prefers-color-scheme: dark)');
  const root = document.documentElement;
  let explicit;
  try {
    const saved = localStorage.getItem('theme');
    if (saved === 'light' || saved === 'dark') explicit = saved;
  } catch {
    // The system theme remains available when storage is disabled.
  }

  function apply() {
    const dark = explicit ? explicit === 'dark' : preferred.matches;
    root.dataset.theme = dark ? 'dark' : 'light';
    const button = document.getElementById('theme');
    if (!button) return;
    button.textContent = dark ? '☀️' : '🌙';
    button.setAttribute('aria-label', dark ? 'Включить светлую тему' : 'Включить тёмную тему');
    button.title = button.getAttribute('aria-label');
  }

  apply();
  document.addEventListener('DOMContentLoaded', () => {
    apply();
    document.getElementById('theme').addEventListener('click', () => {
      explicit = root.dataset.theme === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem('theme', explicit);
      } catch {
        window.dispatchEvent(new Event('trainer-storage-error'));
      }
      apply();
    });
  });
  preferred.addEventListener('change', apply);
  window.addEventListener('storage', (event) => {
    if (event.key !== 'theme') return;
    explicit = event.newValue === 'light' || event.newValue === 'dark' ? event.newValue : undefined;
    apply();
  });
})();
