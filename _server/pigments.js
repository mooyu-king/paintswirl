import * as spectralModule from './vendor/spectral.cjs';

const spectral = spectralModule.default ?? globalThis.spectral;
export const pigments = Object.freeze([
  { name: 'Red', full: 'Warm Red', hex: '#DE3E47' },
  { name: 'Yellow', full: 'Lemon Yellow', hex: '#FCD200' },
  { name: 'Blue', full: 'Deep Blue', hex: '#002185' },
  { name: 'Magenta', full: 'Rose Magenta', hex: '#D23578' },
  { name: 'White', full: 'Titanium White', hex: '#FAFAFA' },
  { name: 'Black', full: 'Carbon Black', hex: '#222222' },
]);
const colors = pigments.map(pigment => new spectral.Color(pigment.hex));
export const maxDrops = 30;
export const maxAttempts = 3;
export const carAttempts = 1;
export const isCarModel = model => model === 'chiron' || model === 'g-class';
export const emptyRecipe = () => pigments.map(() => 0);
export const countDrops = recipe => recipe.reduce((sum, amount) => sum + amount, 0);
const mixCache = new Map();
const dayMilliseconds = 86_400_000;
const colorDeckStart = Date.UTC(2026, 11, 4);
const practiceColors = [
  ['Red', [1, 0, 0, 0, 0, 0]],
  ['Yellow', [0, 1, 0, 0, 0, 0]],
  ['Blue', [0, 0, 1, 0, 0, 0]],
  ['Magenta', [0, 0, 0, 1, 0, 0]],
  ['White', [0, 0, 0, 0, 1, 0]],
  ['Black', [0, 0, 0, 0, 0, 1]],
  ['Orange', [1, 1, 0, 0, 0, 0]],
  ['Green', [0, 1, 1, 0, 0, 0]],
  ['Purple', [0, 0, 1, 1, 0, 0]],
  ['Pink', [0, 0, 0, 1, 1, 0]],
];
export const practiceColorCount = practiceColors.length;

// Every recipe can score 100 with the in-game palette. The tests check every card
// against the full range of two-pigment blends and all blends of up to four drops.
const dailyRecipes = [
  // Red and rose
  [0, 2, 0, 4, 3, 0], [8, 2, 0, 0, 0, 10],
  [0, 1, 0, 4, 4, 0], [3, 0, 0, 0, 4, 3],
  [4, 0, 0, 4, 1, 3], [1, 3, 0, 6, 0, 4],
  [1, 3, 0, 6, 10, 0], [3, 0, 0, 3, 8, 1],
  // Amber and earth
  [4, 4, 0, 0, 6, 0], [3, 8, 0, 0, 0, 4],
  [6, 6, 0, 0, 0, 8], [0, 2, 0, 2, 6, 0],
  [10, 8, 2, 0, 0, 0], [3, 2, 0, 0, 4, 3],
  [2, 3, 0, 0, 6, 0], [3, 4, 0, 0, 3, 4],
  // Olive and lime
  [0, 8, 3, 0, 0, 6], [0, 3, 0, 2, 0, 8],
  [0, 8, 2, 0, 8, 0], [0, 6, 4, 0, 0, 8],
  [0, 3, 2, 2, 8, 0], [0, 1, 0, 0, 6, 4],
  [3, 6, 2, 0, 8, 0], [2, 2, 0, 0, 4, 6],
  // Leaf green
  [0, 4, 4, 0, 6, 0], [0, 4, 8, 4, 4, 0],
  [0, 3, 4, 0, 10, 3], [0, 4, 6, 0, 0, 10],
  [0, 3, 4, 0, 4, 4], [4, 6, 8, 0, 0, 0],
  [0, 3, 6, 2, 6, 0], [0, 3, 4, 4, 0, 2],
  // Teal
  [3, 2, 8, 0, 0, 6], [0, 2, 6, 3, 2, 0],
  [2, 2, 6, 0, 6, 0], [0, 3, 8, 3, 3, 0],
  [0, 2, 6, 0, 3, 8], [0, 2, 6, 0, 6, 1],
  [2, 1, 3, 0, 8, 2], [0, 2, 4, 3, 1, 2],
  // Slate and blue
  [0, 0, 8, 0, 3, 4], [0, 0, 4, 3, 8, 0],
  [0, 0, 3, 2, 3, 0], [0, 1, 6, 2, 4, 0],
  [1, 1, 6, 0, 8, 0], [6, 0, 8, 0, 4, 0],
  [0, 0, 2, 2, 4, 4], [3, 0, 8, 0, 2, 4],
  // Violet and plum
  [0, 0, 4, 10, 3, 0], [0, 0, 0, 6, 4, 3],
  [0, 0, 2, 4, 6, 0], [3, 2, 4, 10, 0, 0],
  [3, 0, 2, 3, 10, 0], [0, 0, 0, 6, 6, 8],
  [0, 0, 6, 6, 4, 0], [2, 0, 0, 6, 8, 3],
  // Neutrals
  [0, 3, 6, 8, 0, 0], [0, 0, 2, 0, 6, 4],
  [0, 0, 0, 3, 4, 8], [2, 0, 0, 0, 10, 6],
  [0, 0, 2, 0, 6, 8], [0, 0, 4, 0, 4, 10],
  [0, 3, 4, 6, 0, 0], [6, 1, 3, 0, 10, 0],
];

export function mixPaint(recipe) {
  const total = countDrops(recipe);
  if (!total) return null;
  const key = recipe.join(',');
  if (mixCache.has(key)) return mixCache.get(key);
  const parts = colors.flatMap((color, i) => recipe[i] ? [[color, recipe[i] / total]] : []);
  const hex = parts.length === 1
    ? pigments[recipe.findIndex(amount => amount > 0)].hex
    : spectral.mix(...parts).toString().toUpperCase();
  if (mixCache.size >= 512) mixCache.clear();
  mixCache.set(key, hex);
  return hex;
}

function lab(hex) {
  const [r, g, b] = hex.slice(1).match(/../g).map(pair => {
    const channel = parseInt(pair, 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const transform = value => value > (6 / 29) ** 3
    ? Math.cbrt(value)
    : value / (3 * (6 / 29) ** 2) + 4 / 29;
  const x = transform((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047);
  const y = transform(0.2126729 * r + 0.7151522 * g + 0.0721750 * b);
  const z = transform((0.0193339 * r + 0.1191920 * g + 0.9503041 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

const radians = degrees => degrees * Math.PI / 180;
const chromaRatio = chroma => chroma ** 7 / (chroma ** 7 + 25 ** 7);

export function deltaE2000([l1, a1, b1], [l2, a2, b2]) {
  const meanChroma = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2;
  const gain = (1 - Math.sqrt(chromaRatio(meanChroma))) / 2;
  const adjustedA1 = (1 + gain) * a1;
  const adjustedA2 = (1 + gain) * a2;
  const c1 = Math.hypot(adjustedA1, b1);
  const c2 = Math.hypot(adjustedA2, b2);
  const hue = (a, b) => (Math.atan2(b, a) * 180 / Math.PI + 360) % 360;
  const h1 = hue(adjustedA1, b1);
  const h2 = hue(adjustedA2, b2);
  const hueGap = h2 - h1;
  const hasHue = c1 !== 0 && c2 !== 0;
  let hueChange = hasHue ? hueGap : 0;
  if (hasHue && Math.abs(hueGap) > 180) hueChange += hueGap > 0 ? -360 : 360;
  let meanHue = hasHue ? (h1 + h2) / 2 : h1 + h2;
  if (hasHue && Math.abs(hueGap) > 180) meanHue += meanHue < 180 ? 180 : -180;
  const meanL = (l1 + l2) / 2;
  const meanC = (c1 + c2) / 2;
  const hueWeight = 1 - 0.17 * Math.cos(radians(meanHue - 30))
    + 0.24 * Math.cos(radians(2 * meanHue))
    + 0.32 * Math.cos(radians(3 * meanHue + 6))
    - 0.20 * Math.cos(radians(4 * meanHue - 63));
  const lightOffset = (meanL - 50) ** 2;
  const lightness = (l2 - l1) / (1 + 0.015 * lightOffset / Math.sqrt(20 + lightOffset));
  const chroma = (c2 - c1) / (1 + 0.045 * meanC);
  const hueDistance = 2 * Math.sqrt(c1 * c2) * Math.sin(radians(hueChange / 2))
    / (1 + 0.015 * meanC * hueWeight);
  const rotation = -2 * Math.sqrt(chromaRatio(meanC))
    * Math.sin(radians(60 * Math.exp(-(((meanHue - 275) / 25) ** 2))));
  return Math.sqrt(Math.max(0, lightness ** 2 + chroma ** 2 + hueDistance ** 2 + rotation * chroma * hueDistance));
}

export function grade(target, mix) {
  const targetLab = lab(target);
  const mixLab = lab(mix);
  const error = mixLab.map((value, i) => value - targetLab[i]);
  const distance = deltaE2000(targetLab, mixLab);
  const score = distance === 0 ? 100 : Math.min(99.9, Math.round(1000 * Math.exp(-distance / 35)) / 10);
  const notes = [];
  if (distance === 0) notes.push('Exact match');
  else if (distance < 1) notes.push('Visually very close');
  else {
    if (Math.abs(error[0]) >= 1.4) notes.push(error[0] > 0 ? 'Lighter' : 'Darker');
    if (Math.abs(error[1]) >= 1.4) notes.push(error[1] > 0 ? 'Redder' : 'Greener');
    if (Math.abs(error[2]) >= 1.4) notes.push(error[2] > 0 ? 'Yellower' : 'Bluer');
  }
  return { score, distance, notes: notes.join(' · ') || 'Close match' };
}

export function today(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function seededRandom(key) {
  let seed = 2166136261;
  for (const char of key) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
  return limit => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) % limit;
  };
}

function legacyRecipe(mode, key) {
  const next = seededRandom(`v1:${mode}:${key}`);
  const recipe = emptyRecipe();
  const primary = next(4);
  const secondary = (primary + 1 + next(3)) % 4;
  recipe[primary] = 2 + next(6);
  recipe[secondary] = 1 + next(5);
  recipe[4] = next(7);
  recipe[5] = next(4) === 0 ? 1 : 0;
  return recipe;
}

function dailyRecipe(mode, daysSinceStart) {
  const daysPerDeck = dailyRecipes.length / 2;
  const cycle = Math.floor(daysSinceStart / daysPerDeck);
  const dayInDeck = daysSinceStart % daysPerDeck;
  // Alternating pools prevent repeats on adjacent days, even between deck cycles.
  const parity = dayInDeck % 2;
  const deck = dailyRecipes.filter((_, index) => index % 2 === parity);
  const next = seededRandom(`v2:${cycle}:${parity}`);
  for (let i = deck.length - 1; i > 0; i--) {
    const swap = next(i + 1);
    [deck[i], deck[swap]] = [deck[swap], deck[i]];
  }
  const modeOffset = mode === 'car' ? 1 : 0;
  return [...deck[dayInDeck - parity + modeOffset]];
}

export function getChallenge(mode, key) {
  if (mode === 'practice') {
    const index = Number.isInteger(key) && key >= 0 && key < practiceColorCount ? key : 0;
    const [name, sourceRecipe] = practiceColors[index];
    const recipe = [...sourceRecipe];
    return { key: index, name, recipe, hex: mixPaint(recipe) };
  }
  const date = Date.parse(`${key}T00:00:00Z`);
  const daysSinceStart = (date - colorDeckStart) / dayMilliseconds;
  // Keep both the current round and saved rounds on their original target.
  const recipe = (mode === 'color' || mode === 'car') && daysSinceStart >= 0
    ? dailyRecipe(mode, daysSinceStart)
    : legacyRecipe(mode, key);
  const challenge = { key, recipe, hex: mixPaint(recipe) };
  if (mode === 'car') {
    const day = Math.floor(date / dayMilliseconds);
    challenge.model = day % 2 === 0 ? 'chiron' : 'g-class';
  }
  return challenge;
}

export function replaySession(raw, target, mode='color', defaultCarModel='chiron') {
  const validRecipe = recipe => Array.isArray(recipe) && recipe.length === pigments.length &&
    recipe.every(value => Number.isInteger(value) && value >= 0 && value <= maxDrops) &&
    countDrops(recipe) <= maxDrops;
  const draft = validRecipe(raw?.recipe) ? raw.recipe : emptyRecipe();
  const attempts = [];
  let painted = null;
  const savedAttempts=Array.isArray(raw?.attempts) ? raw.attempts.slice(0,maxAttempts) : [];
  for(const [index,recipe] of savedAttempts.entries()) {
    if(!validRecipe(recipe) || !countDrops(recipe)) continue;
    const hex=mixPaint(recipe);
    if(index===raw?.painted) painted=attempts.length;
    attempts.push({recipe,hex,...grade(target,hex)});
  }
  if(mode==='car') {
    const model = isCarModel(raw?.model) ? raw.model : defaultCarModel;
    if(attempts.length) {
      // Use the old applied coat when present, otherwise keep the first attempt spent that day.
      const attempt=attempts[painted??0];
      return {recipe:attempt.recipe,mixed:true,attempts:[attempt],painted:0,model};
    }
    return {recipe:draft,mixed:false,attempts,painted,model};
  }
  const mixed = raw?.mixed===true && countDrops(draft)>0;
  return { recipe: draft, mixed, attempts, painted };
}
