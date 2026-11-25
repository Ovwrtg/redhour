// The icons you can pick for the browser tab. Each one is a small drawing (SVG) of the
// Redhour logo: an hourglass whose red sand collects into a tomato. Files of the logo
// itself are in static/brand/.

const DEFAULT_ICON = 'graphite';

// The logo's parts, drawn on a 100 × 100 grid.
const GLASS = 'M24 12H76M24 90H76M30 12C30 36 44 42 44 51C44 60 30 66 30 90M70 12C70 36 56 42 56 51C56 60 70 66 70 90';
const SAND = 'M40 27H60C58 34 53 39 50 43C47 39 42 34 40 27Z';
const LEAVES = 'M50 57L51.53 61.4L56.18 61.49L52.47 64.3L53.82 68.76L50 66.1L46.18 68.76L47.53 64.3L43.82 61.49L48.47 61.4Z';
const RED = '#d7332a';
const GREEN = '#3fa35e';

// The hourglass with its sand, its stream and the tomato at the bottom.
function hourglass(glass, sand, leaves) {
  return `<path d="${GLASS}" fill="none" stroke="${glass}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>`
    + `<path d="${SAND}" fill="${sand}"/>`
    + `<path d="M50 43V58" fill="none" stroke="${sand}" stroke-width="2.2"/>`
    + `<circle cx="50" cy="74" r="11.5" fill="${sand}"/>`
    + (leaves ? `<path d="${LEAVES}" fill="${leaves}" stroke="${leaves}" stroke-width="1.2" stroke-linejoin="round"/>` : '');
}

// Drawn in `currentColor`, which is one colour on a light browser theme and another on a dark one.
function followsTheme(light, dark, art) {
  return `<style>g{color:${light}}@media(prefers-color-scheme:dark){g{color:${dark}}}</style><g>${art}</g>`;
}

// A rounded square with the hourglass shrunk inside it.
function tile(background, art) {
  return `${background}<g transform="translate(50 51) scale(.72) translate(-50 -51)">${art}</g>`;
}

const DRAWINGS = {
  // The logo itself: the app icon. Its id stays 'graphite' so saved choices keep working.
  graphite: {
    label: 'Redhour',
    art: tile('<rect width="100" height="100" rx="22" fill="#2c2c2e"/>', hourglass('#e8e6e1', '#e5483a', GREEN)),
  },
  plain: {
    label: 'Plain',
    art: followsTheme('#2a2a2a', '#e8e6e1', hourglass('currentColor', RED, GREEN)),
  },
  bold: {
    label: 'Bold',
    // Thicker lines, and no stream or leaves, so it stays clear at 16 pixels.
    art: followsTheme('#2a2a2a', '#e8e6e1',
      '<path d="M24 13H76M24 89H76M30 13C30 36 43 42 43 51C43 60 30 66 30 89M70 13C70 36 57 42 57 51C57 60 70 66 70 89" '
      + 'fill="none" stroke="currentColor" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>'
      + `<path d="M41 28H59C57 34 53 38 50 42C47 38 43 34 41 28Z" fill="${RED}"/>`
      + `<circle cx="50" cy="73.5" r="10.5" fill="${RED}"/>`),
  },
  mono: {
    label: 'Mono',
    art: followsTheme('#1c1c1e', '#f5f5f7', hourglass('currentColor', 'currentColor')),
  },
  red: {
    label: 'Red line',
    art: followsTheme(RED, '#f0564a', hourglass('currentColor', 'currentColor', GREEN)),
  },
  tile: {
    label: 'Tile',
    art: tile(`<rect width="100" height="100" rx="22" fill="${RED}"/>`, hourglass('#fff', '#fff', RED)),
  },
  frost: {
    label: 'Frost',
    art: tile('<rect x="1" y="1" width="98" height="98" rx="21" fill="#f4f4f6" stroke="#d5d5db" stroke-width="2"/>',
      hourglass('#2a2a2a', RED, '#2f8a4c')),
  },
  tomato: {
    label: 'Tomato',
    // A tomato with a white hourglass inside: the logo's alternative design.
    art: `<path fill="${RED}" d="M50 24C30 18 8 30 9 54C10 78 30 92 50 92C70 92 90 78 91 54C92 30 70 18 50 24Z"/>`
      + '<g transform="translate(50 60) scale(.74) translate(-50 -50)">'
      + '<path fill="#fff" d="M30 24H70V30C70 40 56 45 55 50C56 55 70 60 70 70V76H30V70C30 60 44 55 45 50C44 45 30 40 30 30Z"/>'
      + `<path fill="${RED}" d="M37 38H63C60 43 53 46 50 49C47 46 40 43 37 38ZM35 72C38 63 46 60 50 59C54 60 62 63 65 72Z"/>`
      + `<rect x="49" y="48" width="2" height="12" fill="${RED}"/></g>`
      + `<path d="M50 24C50 18 51.5 13 55.5 9.5" fill="none" stroke="${GREEN}" stroke-width="4" stroke-linecap="round"/>`
      + `<path fill="${GREEN}" d="M50 22C44 21 36 20 29 24C35 27 41 27.5 45 27C42 30 40 34 39.5 38C44 35.5 48 31.5 50 28.5`
      + 'C52 31.5 56 35.5 60.5 38C60 34 58 30 55 27C59 27.5 65 27 71 24C64 20 56 21 50 22Z"/>',
  },
};

export const TAB_ICONS = Object.entries(DRAWINGS).map(([id, icon]) => ({ id, label: icon.label }));

// Falls back to the default for a saved choice that no longer exists
// (such as the plain tomatoes from before the app was called Redhour).
export function resolveTabIcon(id) {
  return id in DRAWINGS ? id : DEFAULT_ICON;
}

export function tabIconUrl(id) {
  const drawing = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${DRAWINGS[resolveTabIcon(id)].art}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(drawing)}`;
}
