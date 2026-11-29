// Ostatnio użyte kolory (motyw gracza albo wygląd z panelu) – nakładane od razu przy starcie, zanim launcher wczyta resztę (bez mignięcia).
try {
  const look = JSON.parse(localStorage.getItem('melina.look') || 'null');
  const saved = look && look.colors ? look : JSON.parse(localStorage.getItem('melina.appearance') || 'null');
  if (saved && saved.colors && window.MelinaTheme) window.MelinaTheme.apply(saved.colors);
} catch { /* domyślny wygląd */ }
