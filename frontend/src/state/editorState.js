import { createPixelData, getPixelIndex, inBounds, generateId, resizePixels } from '../utils/pixel.js';
import { floodFill } from '../utils/floodFill.js';
import { bresenhamPoints } from '../utils/drawLine.js';
import { mergeLayerPixels } from '../utils/compose.js';

// 编辑器文档的纯状态模块：所有操作均为不可变更新，返回新 doc。
// 不变量：doc 至少一帧；每帧至少一层；activeFrameIdx 在范围内；
// activeLayerId 必须是当前帧中存在的图层。ID 生成可通过 ids(prefix) 注入。

function makeLayer(width, height, ids, name = '图层') {
  return {
    id: ids('layer'),
    name,
    visible: true,
    pixels: createPixelData(width, height, null)
  };
}

function makeFrame(width, height, ids) {
  const frame = { id: ids('frame'), layers: [] };
  frame.layers = [makeLayer(width, height, ids)];
  return frame;
}

function updateFrameAt(doc, idx, updater) {
  const frames = doc.frames.slice();
  frames[idx] = updater(frames[idx]);
  return { ...doc, frames };
}

function updateActiveFrame(doc, updater) {
  return updateFrameAt(doc, doc.activeFrameIdx, updater);
}

function updateActiveLayerPixels(doc, updatePixels) {
  return updateActiveFrame(doc, (frame) => ({
    ...frame,
    layers: frame.layers.map(layer =>
      layer.id === doc.activeLayerId ? { ...layer, pixels: updatePixels(layer.pixels) } : layer
    )
  }));
}

export function createDocument(width, height, ids = generateId) {
  const frame = makeFrame(width, height, ids);
  return {
    width,
    height,
    frames: [frame],
    activeFrameIdx: 0,
    activeLayerId: frame.layers[0].id
  };
}

// 修正选中状态使其满足不变量；已有效时返回原引用。
export function ensureSelection(doc) {
  const activeFrameIdx = Math.min(Math.max(doc.activeFrameIdx, 0), doc.frames.length - 1);
  const frame = doc.frames[activeFrameIdx];
  const hasLayer = frame.layers.some(l => l.id === doc.activeLayerId);
  const activeLayerId = hasLayer ? doc.activeLayerId : frame.layers[0].id;
  if (activeFrameIdx === doc.activeFrameIdx && activeLayerId === doc.activeLayerId) {
    return doc;
  }
  return { ...doc, activeFrameIdx, activeLayerId };
}

export function selectFrame(doc, idx) {
  const clamped = Math.min(Math.max(idx, 0), doc.frames.length - 1);
  if (clamped === doc.activeFrameIdx) return ensureSelection(doc);
  return ensureSelection({ ...doc, activeFrameIdx: clamped });
}

export function selectLayer(doc, layerId) {
  const frame = doc.frames[doc.activeFrameIdx];
  if (!frame.layers.some(l => l.id === layerId)) return doc;
  if (layerId === doc.activeLayerId) return doc;
  return { ...doc, activeLayerId: layerId };
}

export function resizeDocument(doc, newW, newH) {
  const frames = doc.frames.map(f => ({
    ...f,
    layers: f.layers.map(l => ({
      ...l,
      pixels: resizePixels(l.pixels, doc.width, doc.height, newW, newH)
    }))
  }));
  return { ...doc, width: newW, height: newH, frames };
}

// 单点绘制：pencil 写色、eraser 置空、fill 泛洪填充；越界时不产生更新。
export function applyToolAt(doc, x, y, { tool, color }) {
  if (!inBounds(x, y, doc.width, doc.height)) return doc;
  const idx = getPixelIndex(x, y, doc.width);
  return updateActiveLayerPixels(doc, (pixels) => {
    if (tool === 'eraser') {
      const next = pixels.slice();
      next[idx] = null;
      return next;
    }
    if (tool === 'fill') {
      return floodFill(pixels, doc.width, doc.height, x, y, color);
    }
    const next = pixels.slice();
    next[idx] = color;
    return next;
  });
}

// 连续线段：pencil/eraser 沿 Bresenham 线段一次性写入，只产生一次状态更新；
// 其它工具退化为在终点单点绘制。
export function applyLine(doc, x0, y0, x1, y1, { tool, color }) {
  if (tool !== 'pencil' && tool !== 'eraser') {
    return applyToolAt(doc, x1, y1, { tool, color });
  }
  const points = bresenhamPoints(x0, y0, x1, y1)
    .filter(([x, y]) => inBounds(x, y, doc.width, doc.height));
  if (points.length === 0) return doc;
  const value = tool === 'eraser' ? null : color;
  return updateActiveLayerPixels(doc, (pixels) => {
    const next = pixels.slice();
    for (const [x, y] of points) {
      next[getPixelIndex(x, y, doc.width)] = value;
    }
    return next;
  });
}

function cloneFrameLayers(frame, ids) {
  return frame.layers.map(l => ({ ...l, id: ids('layer'), pixels: l.pixels.slice() }));
}

export function addFrame(doc, ids = generateId) {
  const source = doc.frames[doc.activeFrameIdx];
  const copy = { id: ids('frame'), layers: cloneFrameLayers(source, ids) };
  const frames = doc.frames.slice();
  frames.splice(doc.activeFrameIdx + 1, 0, copy);
  return {
    ...doc,
    frames,
    activeFrameIdx: doc.activeFrameIdx + 1,
    activeLayerId: copy.layers[0].id
  };
}

export function removeFrame(doc, idx) {
  if (doc.frames.length <= 1) return doc;
  if (idx < 0 || idx >= doc.frames.length) return doc;
  const frames = doc.frames.slice();
  frames.splice(idx, 1);
  const activeFrameIdx = Math.max(0, doc.activeFrameIdx - (idx <= doc.activeFrameIdx ? 1 : 0));
  return ensureSelection({ ...doc, frames, activeFrameIdx });
}

export function duplicateFrame(doc, idx, ids = generateId) {
  const source = doc.frames[idx];
  if (!source) return doc;
  const copy = { id: ids('frame'), layers: cloneFrameLayers(source, ids) };
  const frames = doc.frames.slice();
  frames.splice(idx + 1, 0, copy);
  return { ...doc, frames };
}

export function addLayer(doc, ids = generateId) {
  const frame = doc.frames[doc.activeFrameIdx];
  const layer = makeLayer(doc.width, doc.height, ids, `图层 ${frame.layers.length + 1}`);
  return {
    ...updateActiveFrame(doc, f => ({ ...f, layers: [layer, ...f.layers] })),
    activeLayerId: layer.id
  };
}

export function removeLayer(doc, layerId) {
  const frame = doc.frames[doc.activeFrameIdx];
  if (frame.layers.length <= 1) return doc;
  if (!frame.layers.some(l => l.id === layerId)) return doc;
  const layers = frame.layers.filter(l => l.id !== layerId);
  const next = updateActiveFrame(doc, f => ({ ...f, layers }));
  if (layerId === doc.activeLayerId) {
    return { ...next, activeLayerId: layers[0].id };
  }
  return next;
}

export function toggleLayerVisible(doc, layerId) {
  return updateActiveFrame(doc, (frame) => ({
    ...frame,
    layers: frame.layers.map(l => l.id === layerId ? { ...l, visible: !l.visible } : l)
  }));
}

export function renameLayer(doc, layerId, name) {
  return updateActiveFrame(doc, (frame) => ({
    ...frame,
    layers: frame.layers.map(l => l.id === layerId ? { ...l, name } : l)
  }));
}

export function mergeDown(doc, layerId) {
  const frame = doc.frames[doc.activeFrameIdx];
  const idx = frame.layers.findIndex(l => l.id === layerId);
  if (idx < 0 || idx >= frame.layers.length - 1) return doc;
  const current = frame.layers[idx];
  const below = frame.layers[idx + 1];
  const mergedPixels = mergeLayerPixels(current.pixels, below.pixels);
  const layers = frame.layers.slice();
  layers[idx + 1] = { ...below, pixels: mergedPixels };
  layers.splice(idx, 1);
  const next = updateActiveFrame(doc, f => ({ ...f, layers }));
  if (doc.activeLayerId === layerId) {
    return { ...next, activeLayerId: layers[idx] ? layers[idx].id : layers[0].id };
  }
  return next;
}
