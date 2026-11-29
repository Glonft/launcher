// Gotowe motywy launchera – jeden wpis = jeden motyw (dodanie nowego to dopisanie obiektu i pliku tła w renderer/themes/).
// Kolory: tło, kafelki, akcent (przycisk Graj, linki, aktywne ikony), drugi kolor (pobieranie w tle, mody z paczki).
// dim = przyciemnienie tła (0–80%), blur = rozmycie tła (0–20 px).
window.MelinaThemes = [
  { id: 'noc', name: 'Noc nad Meliną', desc: 'Granat, nocne góry i księżyc', bg: 'themes/noc.jpg', dim: 30, blur: 0,
    colors: { bg: '#0c1220', card: '#141c2e', accent: '#4fb3ff', second: '#7ee0c3' } },
  { id: 'nether', name: 'Nether', desc: 'Netherrack, lawa i jasne iskry', bg: 'themes/nether.jpg', dim: 30, blur: 0,
    colors: { bg: '#160807', card: '#24100d', accent: '#ff7a3d', second: '#ffc24d' } },
  { id: 'end', name: 'End', desc: 'Pływające wyspy i fioletowa pustka', bg: 'themes/end.jpg', dim: 25, blur: 0,
    colors: { bg: '#0d0818', card: '#1a1230', accent: '#c084fc', second: '#e9e4a6' } },
  { id: 'las', name: 'Las', desc: 'Zielone wzgórza o zmierzchu', bg: 'themes/las.jpg', dim: 35, blur: 0,
    colors: { bg: '#0c1712', card: '#15241c', accent: '#6fd36f', second: '#ffd27a' } },
  { id: 'glebiny', name: 'Głębiny', desc: 'Dno oceanu, wodorosty i promienie', bg: 'themes/glebiny.jpg', dim: 30, blur: 0,
    colors: { bg: '#06141c', card: '#0d2230', accent: '#3fd4e0', second: '#7aa8ff' } },
  { id: 'mroz', name: 'Mroźne szczyty', desc: 'Ośnieżone góry i padający śnieg', bg: 'themes/mroz.jpg', dim: 40, blur: 0,
    colors: { bg: '#0e1622', card: '#182435', accent: '#a8d8ff', second: '#f0f6ff' } },
  { id: 'pustynia', name: 'Pustynia', desc: 'Zachód słońca nad wydmami', bg: 'themes/pustynia.jpg', dim: 35, blur: 0,
    colors: { bg: '#1a0f14', card: '#2a1820', accent: '#ffb35c', second: '#ff6f91' } },
];
