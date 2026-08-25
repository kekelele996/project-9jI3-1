import {
  DEFAULT_FPS,
  MIN_FPS,
  MAX_FPS,
  DEFAULT_PALETTE,
  TOOL_PENCIL,
  TOOL_ERASER,
  TOOL_FILL
} from '../constants/index.js';
import {
  createPixelData,
  getPixelIndex,
  inBounds,
  generateId,
  resizePixels
} from './../utils/pixel.js';
import { floodFill } from '../utils/floodFill.js';
import { bresenhamPoints } from '../utils/drawLine.js';
import { mergeLayerPixels } from '../utils/compose.js';

// Pure, framework-agnostic editor state. Every exported operation returns a new
// state object (or the same reference when nothing changes) and never mutates
// its input, so it can be exercised directly in tests without React.
//
// ID generation is injected: callers pass an `idGen(prefix)` function. This
// keeps the module deterministic under test while defaulting to the shared
// random generator in production.

export const defaultIdGen = generateId;

function createLayer(width, height, name, idGen) {
  return {
    id: idGen('layer'),
    name,
    visible: true,
    pixels: createPixelData(width, height, null)
  };
}

export function createFrame(width, height, idGen = defaultIdGen) {
  return {
    id: idGen('frame'),
    layers: [createLayer(width, height, '图层', idGen)]
  };
}

export function createInitialState(width, height, options = {}) {
  const idGen = options.idGen || defaultIdGen;
  const frame = createFrame(width, height, idGen);
  return {
    width,
    height,
    frames: [frame],
    activeFrameIdx: 0,
    activeLayerId: frame.layers[0].id,
    currentTool: options.tool || TOOL_PENCIL,
    currentColor: options.color || DEFAULT_PALETTE[0],
    palette: options.palette || DEFAULT_PALETTE,
    fps: clampFps(options.fps ?? DEFAULT_FPS)
  };
}

// ---- selectors -----------------------------------------------------------

export function getCurrentFrame(state) {
  return state.frames[state.activeFrameIdx];
}

export function getActiveLayer(state) {
  const frame = getCurrentFrame(state);
  if (!frame) return null;
  return frame.layers.find(l => l.id === state.activeLayerId) || frame.layers[0];
}

// ---- invariants ----------------------------------------------------------

// Guarantees: at least one frame, every frame has at least one layer, the
// active frame index is in range and the active layer id points at a layer of
// the active frame. Returns the same reference when already valid.
export function normalize(state, idGen = defaultIdGen) {
  let frames = state.frames;

  if (!frames || frames.length === 0) {
    frames = [createFrame(state.width, state.height, idGen)];
  }

  let framesChanged = frames !== state.frames;
  frames = frames.map(frame => {
    if (frame.layers && frame.layers.length > 0) return frame;
    framesChanged = true;
    return { ...frame, layers: [createLayer(state.width, state.height, '图层', idGen)] };
  });

  const activeFrameIdx = Math.max(0, Math.min(frames.length - 1, state.activeFrameIdx));
  const activeFrame = frames[activeFrameIdx];
  const layerExists = activeFrame.layers.some(l => l.id === state.activeLayerId);
  const activeLayerId = layerExists ? state.activeLayerId : activeFrame.layers[0].id;

  if (
    !framesChanged &&
    activeFrameIdx === state.activeFrameIdx &&
    activeLayerId === state.activeLayerId
  ) {
    return state;
  }
  return { ...state, frames, activeFrameIdx, activeLayerId };
}

// ---- helpers -------------------------------------------------------------

function replaceFrame(state, idx, updater) {
  const target = state.frames[idx];
  const nextFrame = updater(target);
  if (nextFrame === target) return state;
  const frames = state.frames.slice();
  frames[idx] = nextFrame;
  return { ...state, frames };
}

function replaceActiveLayer(frame, activeLayerId, updater) {
  let changed = false;
  const layers = frame.layers.map(layer => {
    if (layer.id !== activeLayerId) return layer;
    const next = updater(layer);
    if (next !== layer) changed = true;
    return next;
  });
  return changed ? { ...frame, layers } : frame;
}

// Applies `tool` to `layer` for a list of grid points in a single immutable
// pass. Pencil/eraser paint every in-bounds point; fill flood-fills from the
// final point. Returns the original layer if nothing changed.
function applyToolToLayer(layer, tool, color, points, width, height) {
  if (points.length === 0) return layer;

  if (tool === TOOL_FILL) {
    const [x, y] = points[points.length - 1];
    if (!inBounds(x, y, width, height)) return layer;
    const pixels = floodFill(layer.pixels, width, height, x, y, color);
    return pixels === layer.pixels ? layer : { ...layer, pixels };
  }

  const value = tool === TOOL_ERASER ? null : color;
  let pixels = null;
  for (const [x, y] of points) {
    if (!inBounds(x, y, width, height)) continue;
    const idx = getPixelIndex(x, y, width);
    if (!pixels) pixels = layer.pixels.slice();
    pixels[idx] = value;
  }
  return pixels ? { ...layer, pixels } : layer;
}

// ---- drawing (single state update per call) ------------------------------

export function applyTool(state, x, y) {
  return paintPoints(state, [[x, y]]);
}

// Paints a continuous line between two grid cells. Pencil/eraser rasterize the
// full Bresenham segment; other tools act on the endpoint only. The whole
// segment is committed as one immutable update.
export function paintLine(state, x0, y0, x1, y1) {
  if (state.currentTool === TOOL_PENCIL || state.currentTool === TOOL_ERASER) {
    return paintPoints(state, bresenhamPoints(x0, y0, x1, y1));
  }
  return paintPoints(state, [[x1, y1]]);
}

export function paintPoints(state, points) {
  return replaceFrame(state, state.activeFrameIdx, frame =>
    replaceActiveLayer(frame, state.activeLayerId, layer =>
      applyToolToLayer(layer, state.currentTool, state.currentColor, points, state.width, state.height)
    )
  );
}

// ---- canvas scaling ------------------------------------------------------

export function resize(state, newW, newH) {
  if (newW === state.width && newH === state.height) return state;
  const frames = state.frames.map(frame => ({
    ...frame,
    layers: frame.layers.map(layer => ({
      ...layer,
      pixels: resizePixels(layer.pixels, state.width, state.height, newW, newH)
    }))
  }));
  return { ...state, width: newW, height: newH, frames };
}

// ---- frame operations ----------------------------------------------------

function cloneFrame(frame, idGen) {
  return {
    id: idGen('frame'),
    layers: frame.layers.map(l => ({ ...l, id: idGen('layer'), pixels: l.pixels.slice() }))
  };
}

export function setActiveFrame(state, idx) {
  const clamped = Math.max(0, Math.min(state.frames.length - 1, idx));
  if (clamped === state.activeFrameIdx) return state;
  return normalize({ ...state, activeFrameIdx: clamped });
}

// Inserts a copy of the active frame right after it and selects the new frame.
export function addFrame(state, idGen = defaultIdGen) {
  const copy = cloneFrame(state.frames[state.activeFrameIdx], idGen);
  const frames = state.frames.slice();
  frames.splice(state.activeFrameIdx + 1, 0, copy);
  return normalize({ ...state, frames, activeFrameIdx: state.activeFrameIdx + 1 }, idGen);
}

export function duplicateFrame(state, idx, idGen = defaultIdGen) {
  if (idx < 0 || idx >= state.frames.length) return state;
  const copy = cloneFrame(state.frames[idx], idGen);
  const frames = state.frames.slice();
  frames.splice(idx + 1, 0, copy);
  return normalize({ ...state, frames }, idGen);
}

// Removes a frame while preserving the "at least one frame" invariant and
// keeping the selection pointed at a sensible neighbour.
export function removeFrame(state, idx, idGen = defaultIdGen) {
  if (state.frames.length <= 1) return state;
  if (idx < 0 || idx >= state.frames.length) return state;
  const frames = state.frames.slice();
  frames.splice(idx, 1);
  const activeFrameIdx = idx <= state.activeFrameIdx
    ? Math.max(0, state.activeFrameIdx - 1)
    : state.activeFrameIdx;
  return normalize({ ...state, frames, activeFrameIdx }, idGen);
}

// ---- layer operations ----------------------------------------------------

export function setActiveLayer(state, layerId) {
  const frame = getCurrentFrame(state);
  if (!frame.layers.some(l => l.id === layerId)) return state;
  if (layerId === state.activeLayerId) return state;
  return { ...state, activeLayerId: layerId };
}

// Adds a new empty layer on top of the active frame and selects it.
export function addLayer(state, idGen = defaultIdGen) {
  const frame = getCurrentFrame(state);
  const newLayer = createLayer(state.width, state.height, `图层 ${frame.layers.length + 1}`, idGen);
  const next = replaceFrame(state, state.activeFrameIdx, f => ({
    ...f,
    layers: [newLayer, ...f.layers]
  }));
  return { ...next, activeLayerId: newLayer.id };
}

// Removes a layer unless it is the last one in the frame.
export function removeLayer(state, layerId, idGen = defaultIdGen) {
  const frame = getCurrentFrame(state);
  if (frame.layers.length <= 1) return state;
  const next = replaceFrame(state, state.activeFrameIdx, f => ({
    ...f,
    layers: f.layers.filter(l => l.id !== layerId)
  }));
  return normalize(next, idGen);
}

export function toggleLayerVisible(state, layerId) {
  return replaceFrame(state, state.activeFrameIdx, frame =>
    replaceActiveLayerById(frame, layerId, l => ({ ...l, visible: !l.visible }))
  );
}

export function renameLayer(state, layerId, name) {
  return replaceFrame(state, state.activeFrameIdx, frame =>
    replaceActiveLayerById(frame, layerId, l => (l.name === name ? l : { ...l, name }))
  );
}

function replaceActiveLayerById(frame, layerId, updater) {
  let changed = false;
  const layers = frame.layers.map(layer => {
    if (layer.id !== layerId) return layer;
    const next = updater(layer);
    if (next !== layer) changed = true;
    return next;
  });
  return changed ? { ...frame, layers } : frame;
}

// Merges a layer down into the one below it, combining their pixels.
export function mergeDown(state, layerId, idGen = defaultIdGen) {
  const frame = getCurrentFrame(state);
  const idx = frame.layers.findIndex(l => l.id === layerId);
  if (idx < 0 || idx >= frame.layers.length - 1) return state;

  const current = frame.layers[idx];
  const below = frame.layers[idx + 1];
  const mergedPixels = mergeLayerPixels(current.pixels, below.pixels);
  const layers = frame.layers.slice();
  layers[idx + 1] = { ...below, pixels: mergedPixels };
  layers.splice(idx, 1);

  // The merged result keeps the below layer's id. If the merged-away layer was
  // active, move the selection to that result rather than letting normalize
  // fall back to the top layer.
  const activeLayerId = state.activeLayerId === layerId ? below.id : state.activeLayerId;

  const next = replaceFrame({ ...state, activeLayerId }, state.activeFrameIdx, () => ({ ...frame, layers }));
  return normalize(next, idGen);
}

// ---- simple setters ------------------------------------------------------

export function setTool(state, tool) {
  return tool === state.currentTool ? state : { ...state, currentTool: tool };
}

export function setColor(state, color) {
  return color === state.currentColor ? state : { ...state, currentColor: color };
}

export function setPalette(state, palette) {
  return palette === state.palette ? state : { ...state, palette };
}

export function clampFps(value) {
  return Math.max(MIN_FPS, Math.min(MAX_FPS, Number(value) || DEFAULT_FPS));
}

export function setFps(state, value) {
  const clamped = clampFps(value);
  return clamped === state.fps ? state : { ...state, fps: clamped };
}
