// Page wiring: controls <-> parameters <-> URL, font loading, rebuild, download.

import Module from '../vendor/manifold/manifold.js';
import { PARAMS, normalizeParams, buildStand } from './model.js';
import { fetchFont, parseFont } from './text.js';
import { createViewer } from './viewer.js';
import { downloadStl } from './stl.js';

const FONTS = [
  ['russo-one', 'Russo One'],
  ['racing-sans-one', 'Racing Sans One'],
  ['bebas-neue', 'Bebas Neue'],
  ['anton', 'Anton'],
  ['archivo-black', 'Archivo Black'],
  ['orbitron', 'Orbitron'],
  ['audiowide', 'Audiowide'],
  ['michroma', 'Michroma'],
  ['black-ops-one', 'Black Ops One'],
  ['permanent-marker', 'Permanent Marker'],
  ['pacifico', 'Pacifico'],
];
const CUSTOM_FONT = 'custom';

const form = document.getElementById('controls');
const statusEl = document.getElementById('status');
const readoutEl = document.getElementById('readout');
const notesEl = document.getElementById('notes');
const downloadBtn = document.getElementById('download');
const fontSelect = form.querySelector('select[data-param="font"]');
const fontFile = document.getElementById('font-file');

const inputs = [...form.querySelectorAll('[data-param]')];
const outputs = Object.fromEntries(
  [...form.querySelectorAll('[data-out]')].map((el) => [el.dataset.out, el]));

let state = normalizeParams(Object.fromEntries(new URLSearchParams(location.search)));
if (!FONTS.some(([id]) => id === state.font)) state.font = PARAMS.font.def;

let wasm = null;
let viewer = null;
let current = null;
let buildSeq = 0;
let queued = false;
let urlTimer = 0;
const fontCache = new Map();

function setStatus(message) {
  statusEl.textContent = message;
  statusEl.hidden = !message;
}

function getFont(id) {
  if (!fontCache.has(id)) {
    const promise = fetchFont(`fonts/${id}.ttf`);
    promise.catch(() => fontCache.delete(id));
    fontCache.set(id, promise);
  }
  return fontCache.get(id);
}

// ---- controls ---------------------------------------------------------------

function formatValue(key, value) {
  const el = outputs[key];
  const unit = el.dataset.unit || '';
  const step = PARAMS[key].step;
  const digits = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
  const sign = el.dataset.signed !== undefined && value > 0 ? '+' : '';
  return `${sign}${value.toFixed(digits)}${unit}`;
}

function writeControls() {
  for (const el of inputs) {
    const key = el.dataset.param;
    const value = state[key];
    if (el.type === 'checkbox') el.checked = value;
    else if (el.type === 'radio') el.checked = el.value === value;
    else el.value = value;
  }
  refreshControls();
}

// Things that follow from the current values: readouts and disabled states.
function refreshControls() {
  for (const key of Object.keys(outputs)) {
    if (key === 'textSize' && state.textAuto) continue; // filled in after the build
    outputs[key].textContent = formatValue(key, state[key]);
  }
  const disable = (key, off) => {
    for (const el of inputs) if (el.dataset.param === key) el.disabled = off;
  };
  disable('textSize', state.textAuto);
  disable('textPos', state.textAuto);
  disable('driverPos', !state.driver);
  disable('studFit', !state.driver);
}

function readControl(el) {
  const key = el.dataset.param;
  if (el.type === 'checkbox') return { [key]: el.checked };
  if (el.type === 'radio') return el.checked ? { [key]: el.value } : {};
  return { [key]: el.value };
}

function setupControls() {
  for (const [id, name] of FONTS) fontSelect.add(new Option(name, id));
  for (const el of inputs) {
    const spec = PARAMS[el.dataset.param];
    if (spec.type === 'number') {
      el.min = spec.min;
      el.max = spec.max;
      el.step = spec.step;
    } else if (el.type === 'text') {
      el.maxLength = spec.max;
    }
  }
  writeControls();

  form.addEventListener('input', (event) => {
    const el = event.target;
    if (!el.dataset || !el.dataset.param) return;
    state = normalizeParams({ ...state, ...readControl(el) });
    refreshControls();
    scheduleBuild();
    scheduleUrl();
  });
  form.addEventListener('submit', (event) => event.preventDefault());

  fontFile.addEventListener('change', async () => {
    const file = fontFile.files[0];
    fontFile.value = '';
    if (!file) return;
    try {
      const font = parseFont(await file.arrayBuffer());
      fontCache.set(CUSTOM_FONT, Promise.resolve(font));
      let option = fontSelect.querySelector(`option[value="${CUSTOM_FONT}"]`);
      if (!option) {
        option = new Option('', CUSTOM_FONT);
        fontSelect.add(option);
      }
      option.textContent = `Your font: ${file.name}`;
      state = normalizeParams({ ...state, font: CUSTOM_FONT });
      writeControls();
      scheduleBuild();
      scheduleUrl();
    } catch (err) {
      showNotes([`Could not read ${file.name}. Use a .ttf, .otf or .woff font file.`]);
    }
  });

  document.getElementById('reset-view').addEventListener('click', () => viewer && viewer.resetView());
  document.getElementById('reset-all').addEventListener('click', () => {
    state = normalizeParams({});
    writeControls();
    scheduleBuild();
    scheduleUrl();
  });
  downloadBtn.addEventListener('click', () => {
    if (current) downloadStl(current, fileName());
  });
}

// ---- URL --------------------------------------------------------------------

// Only values that differ from the defaults go in the URL. An uploaded font
// cannot be shared this way, so it is left out.
function scheduleUrl() {
  clearTimeout(urlTimer);
  urlTimer = setTimeout(() => {
    const qs = new URLSearchParams();
    for (const [key, spec] of Object.entries(PARAMS)) {
      const value = state[key];
      if (value === spec.def) continue;
      if (key === 'font' && value === CUSTOM_FONT) continue;
      qs.set(key, spec.type === 'bool' ? (value ? '1' : '0') : String(value));
    }
    const query = qs.toString();
    history.replaceState(null, '', query ? `?${query}` : location.pathname);
  }, 250);
}

function fileName() {
  const slug = state.text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return `${slug || 'speed-champions'}-stand.stl`;
}

// ---- build ------------------------------------------------------------------

function showNotes(lines) {
  notesEl.replaceChildren(...lines.map((line) => {
    const p = document.createElement('p');
    p.textContent = line;
    return p;
  }));
}

function scheduleBuild() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    rebuild();
  });
}

async function rebuild() {
  if (!wasm) return;
  const seq = ++buildSeq;
  const notes = [];
  let font = null;
  try {
    font = await getFont(state.font);
  } catch (err) {
    notes.push('The font could not be loaded, so the stand is shown without lettering.');
  }
  if (seq !== buildSeq) return; // a newer change is already on its way

  let result;
  try {
    result = buildStand(wasm, state, font);
  } catch (err) {
    console.error(err);
    showNotes(['That combination could not be built. Try nudging a value.']);
    return;
  }
  current = result;
  if (viewer) viewer.setModel(result);
  setStatus('');
  downloadBtn.disabled = false;

  const { size, text } = result.info;
  readoutEl.textContent = `${size[0].toFixed(0)} × ${size[1].toFixed(0)} × ${size[2].toFixed(0)} mm`;
  if (state.textAuto) {
    outputs.textSize.textContent = text.shown ? `auto · ${text.capHeight.toFixed(1)} mm` : 'auto';
  }
  if (text.noRoom) {
    notes.push('The name wall is too low for lettering. Add lengthwise tilt, base height or lip height.');
  } else if (text.limited) {
    notes.push(`Lettering is limited to ${text.capHeight.toFixed(1)} mm so it stays on the wall.`);
  } else if (text.small) {
    notes.push(`Lettering is only ${text.capHeight.toFixed(1)} mm tall and may not print cleanly.`);
  }
  showNotes(notes);
}

// ---- start ------------------------------------------------------------------

async function start() {
  setupControls();
  try {
    viewer = createViewer(document.getElementById('viewer'));
  } catch (err) {
    console.error(err);
    document.getElementById('viewer').classList.add('no-webgl');
  }
  try {
    wasm = await Module();
    wasm.setup();
  } catch (err) {
    console.error(err);
    setStatus('The model engine could not be loaded. Reload the page to try again.');
    return;
  }
  rebuild();
}

start();
