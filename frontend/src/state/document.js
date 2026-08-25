import {
  createEmptyLayer,
  getPixelIndex,
  inBounds,
  generateId,
  resizePixels
} from '../utils/pixel.js';
import { floodFill } from '../utils/floodFill.js';
import { bresenhamPoints } from '../utils/drawLine.js';
import { mergeLayerPixels } from '../utils/compose.js';
import { TOOL_PENCIL, TOOL_ERASER, TOOL_FILL } from '../constants/index.js';

export const defaultIdGenerator = (prefix) => generateId(prefix);

export function createSequentialIdGenerator(start = 0) {
  let counter = start;
  return (prefix = 'id') => `${prefix}_${counter++}`;
}

export function createDocument(width, height, idGen = defaultIdGenerator) {
  const layer = createEmptyLayer(width, height, idGen);
  const frame = { id: idGen('frame'), layers: [layer] };
  return {
    width,
    height,
    frames: [frame],
    activeFrameIdx: 0,
    activeLayerId: layer.id
  };
}

export function getActiveFrame(doc) {
  return doc.frames[doc.activeFrameIdx] || doc.frames[0];
}

export function getActiveLayer(doc) {
  const frame = getActiveFrame(doc);
  return frame.layers.find((l) => l.id === doc.activeLayerId) || frame.layers[0];
}

export function normalizeSelection(doc) {
  if (doc.frames.length === 0) return doc;
  const activeFrameIdx = Math.max(0, Math.min(doc.activeFrameIdx, doc.frames.length - 1));
  const frame = doc.frames[activeFrameIdx];
  let activeLayerId = doc.activeLayerId;
  if (!frame.layers.some((l) => l.id === activeLayerId)) {
    activeLayerId = frame.layers[0].id;
  }
  if (activeFrameIdx === doc.activeFrameIdx && activeLayerId === doc.activeLayerId) {
    return doc;
  }
  return { ...doc, activeFrameIdx, activeLayerId };
}

function withFrame(doc, frameIdx, updater) {
  const frames = doc.frames.slice();
  frames[frameIdx] = updater(frames[frameIdx]);
  return { ...doc, frames };
}

function mapActiveFrameLayers(doc, mapper) {
  return withFrame(doc, doc.activeFrameIdx, (frame) => ({
    ...frame,
    layers: frame.layers.map(mapper)
  }));
}

function cloneFrameLayers(layers, idGen) {
  return layers.map((l) => ({ ...l, id: idGen('layer'), pixels: l.pixels.slice() }));
}

export function resizeDocument(doc, newWidth, newHeight) {
  const frames = doc.frames.map((frame) => ({
    ...frame,
    layers: frame.layers.map((layer) => ({
      ...layer,
      pixels: resizePixels(layer.pixels, doc.width, doc.height, newWidth, newHeight)
    }))
  }));
  return { ...doc, width: newWidth, height: newHeight, frames };
}

export function applyPixel(doc, x, y, { tool = TOOL_PENCIL, color = null } = {}) {
  if (!inBounds(x, y, doc.width, doc.height)) return doc;
  const idx = getPixelIndex(x, y, doc.width);
  let changed = false;
  const frame = getActiveFrame(doc);
  const layers = frame.layers.map((layer) => {
    if (layer.id !== doc.activeLayerId) return layer;
    if (tool === TOOL_ERASER) {
      if (layer.pixels[idx] === null) return layer;
      const pixels = layer.pixels.slice();
      pixels[idx] = null;
      changed = true;
      return { ...layer, pixels };
    }
    if (tool === TOOL_FILL) {
      const pixels = floodFill(layer.pixels, doc.width, doc.height, x, y, color);
      if (pixels === layer.pixels) return layer;
      changed = true;
      return { ...layer, pixels };
    }
    if (layer.pixels[idx] === color) return layer;
    const pixels = layer.pixels.slice();
    pixels[idx] = color;
    changed = true;
    return { ...layer, pixels };
  });
  if (!changed) return doc;
  return withFrame(doc, doc.activeFrameIdx, (f) => ({ ...f, layers }));
}

export function paintStroke(doc, x0, y0, x1, y1, { tool = TOOL_PENCIL, color = null } = {}) {
  if (tool !== TOOL_PENCIL && tool !== TOOL_ERASER) {
    return applyPixel(doc, x1, y1, { tool, color });
  }
  const frame = getActiveFrame(doc);
  const layer = frame.layers.find((l) => l.id === doc.activeLayerId);
  if (!layer) return doc;
  const pixels = layer.pixels.slice();
  let changed = false;
  for (const [x, y] of bresenhamPoints(x0, y0, x1, y1)) {
    if (!inBounds(x, y, doc.width, doc.height)) continue;
    const idx = getPixelIndex(x, y, doc.width);
    const value = tool === TOOL_ERASER ? null : color;
    if (pixels[idx] !== value) {
      pixels[idx] = value;
      changed = true;
    }
  }
  if (!changed) return doc;
  return withFrame(doc, doc.activeFrameIdx, (f) => ({
    ...f,
    layers: f.layers.map((l) => (l.id === layer.id ? { ...l, pixels } : l))
  }));
}

export function addFrame(doc, idGen = defaultIdGenerator) {
  const source = getActiveFrame(doc);
  const copy = { id: idGen('frame'), layers: cloneFrameLayers(source.layers, idGen) };
  const frames = doc.frames.slice();
  frames.splice(doc.activeFrameIdx + 1, 0, copy);
  return normalizeSelection({
    ...doc,
    frames,
    activeFrameIdx: doc.activeFrameIdx + 1,
    activeLayerId: copy.layers[0].id
  });
}

export function removeFrame(doc, idx) {
  if (doc.frames.length <= 1) return doc;
  if (idx < 0 || idx >= doc.frames.length) return doc;
  const frames = doc.frames.slice();
  frames.splice(idx, 1);
  const activeFrameIdx = idx <= doc.activeFrameIdx
    ? Math.max(0, doc.activeFrameIdx - 1)
    : doc.activeFrameIdx;
  return normalizeSelection({ ...doc, frames, activeFrameIdx });
}

export function duplicateFrame(doc, idx, idGen = defaultIdGenerator) {
  const source = doc.frames[idx];
  if (!source) return doc;
  const copy = { id: idGen('frame'), layers: cloneFrameLayers(source.layers, idGen) };
  const frames = doc.frames.slice();
  frames.splice(idx + 1, 0, copy);
  return normalizeSelection({ ...doc, frames });
}

export function selectFrame(doc, idx) {
  return normalizeSelection({ ...doc, activeFrameIdx: idx });
}

export function addLayer(doc, idGen = defaultIdGenerator) {
  const frame = getActiveFrame(doc);
  const newLayer = {
    ...createEmptyLayer(doc.width, doc.height, idGen),
    name: `图层 ${frame.layers.length + 1}`
  };
  const next = withFrame(doc, doc.activeFrameIdx, (f) => ({
    ...f,
    layers: [newLayer, ...f.layers]
  }));
  return { ...next, activeLayerId: newLayer.id };
}

export function removeLayer(doc, layerId) {
  const frame = getActiveFrame(doc);
  if (frame.layers.length <= 1) return doc;
  const layers = frame.layers.filter((l) => l.id !== layerId);
  if (layers.length === frame.layers.length) return doc;
  const activeLayerId = layerId === doc.activeLayerId ? layers[0].id : doc.activeLayerId;
  const next = withFrame(doc, doc.activeFrameIdx, (f) => ({ ...f, layers }));
  return normalizeSelection({ ...next, activeLayerId });
}

export function toggleLayerVisible(doc, layerId) {
  return mapActiveFrameLayers(doc, (l) =>
    l.id === layerId ? { ...l, visible: !l.visible } : l
  );
}

export function renameLayer(doc, layerId, name) {
  return mapActiveFrameLayers(doc, (l) =>
    l.id === layerId ? { ...l, name } : l
  );
}

export function mergeLayerDown(doc, layerId) {
  const frame = getActiveFrame(doc);
  const idx = frame.layers.findIndex((l) => l.id === layerId);
  if (idx < 0 || idx >= frame.layers.length - 1) return doc;
  const current = frame.layers[idx];
  const below = frame.layers[idx + 1];
  const merged = { ...below, pixels: mergeLayerPixels(current.pixels, below.pixels) };
  const layers = frame.layers.slice();
  layers[idx + 1] = merged;
  layers.splice(idx, 1);
  const activeLayerId = doc.activeLayerId === layerId
    ? (layers[idx] ? layers[idx].id : layers[0].id)
    : doc.activeLayerId;
  const next = withFrame(doc, doc.activeFrameIdx, (f) => ({ ...f, layers }));
  return normalizeSelection({ ...next, activeLayerId });
}

export function selectLayer(doc, layerId) {
  return normalizeSelection({ ...doc, activeLayerId: layerId });
}
