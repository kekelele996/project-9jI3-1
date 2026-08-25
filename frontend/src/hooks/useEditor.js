import { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { DEFAULT_FPS, MIN_FPS, MAX_FPS, DEFAULT_PALETTE, TOOL_PENCIL } from '../constants/index.js';
import { createPixelData } from '../utils/pixel.js';
import { composeFramePixels } from '../utils/compose.js';
import { logger } from '../utils/logger.js';
import {
  defaultIdGenerator,
  createDocument,
  getActiveFrame,
  getActiveLayer,
  resizeDocument,
  applyPixel,
  paintStroke,
  addFrame as addFrameDoc,
  removeFrame as removeFrameDoc,
  duplicateFrame as duplicateFrameDoc,
  addLayer as addLayerDoc,
  removeLayer as removeLayerDoc,
  toggleLayerVisible as toggleLayerVisibleDoc,
  renameLayer as renameLayerDoc,
  mergeLayerDown as mergeLayerDownDoc,
  selectFrame as selectFrameDoc,
  selectLayer as selectLayerDoc
} from '../state/document.js';

export function useEditor(initialWidth, initialHeight, idGen = defaultIdGenerator) {
  const [doc, setDoc] = useState(() => createDocument(initialWidth, initialHeight, idGen));
  const [currentTool, setCurrentTool] = useState(TOOL_PENCIL);
  const [currentColor, setCurrentColor] = useState(DEFAULT_PALETTE[0]);
  const [palette, setPalette] = useState(DEFAULT_PALETTE);
  const [fps, setFps] = useState(DEFAULT_FPS);
  const [playing, setPlaying] = useState(false);
  const [previewIdx, setPreviewIdx] = useState(0);

  const timerRef = useRef(null);
  const idGenRef = useRef(idGen);
  idGenRef.current = idGen;

  const { width, height, frames, activeFrameIdx, activeLayerId } = doc;
  const currentFrame = getActiveFrame(doc);
  const activeLayer = getActiveLayer(doc);

  const resizeAll = useCallback((newW, newH) => {
    setDoc((prev) => resizeDocument(prev, newW, newH));
  }, []);

  const applyPixelTool = useCallback((x, y) => {
    setDoc((prev) => applyPixel(prev, x, y, { tool: currentTool, color: currentColor }));
  }, [currentTool, currentColor]);

  const paintLine = useCallback((x0, y0, x1, y1) => {
    setDoc((prev) => paintStroke(prev, x0, y0, x1, y1, { tool: currentTool, color: currentColor }));
  }, [currentTool, currentColor]);

  const addFrame = useCallback(() => {
    setDoc((prev) => addFrameDoc(prev, idGenRef.current));
    logger.info('frame added');
  }, []);

  const removeFrame = useCallback((idx) => {
    setDoc((prev) => removeFrameDoc(prev, idx));
    logger.info('frame removed');
  }, []);

  const duplicateFrame = useCallback((idx) => {
    setDoc((prev) => duplicateFrameDoc(prev, idx, idGenRef.current));
    logger.info('frame duplicated');
  }, []);

  const setActiveFrameIdx = useCallback((idx) => {
    setDoc((prev) => selectFrameDoc(prev, idx));
  }, []);

  const addLayer = useCallback(() => {
    setDoc((prev) => addLayerDoc(prev, idGenRef.current));
    logger.info('layer added');
  }, []);

  const removeLayer = useCallback((layerId) => {
    setDoc((prev) => removeLayerDoc(prev, layerId));
  }, []);

  const toggleLayerVisible = useCallback((layerId) => {
    setDoc((prev) => toggleLayerVisibleDoc(prev, layerId));
  }, []);

  const renameLayer = useCallback((layerId, name) => {
    setDoc((prev) => renameLayerDoc(prev, layerId, name));
  }, []);

  const mergeDown = useCallback((layerId) => {
    setDoc((prev) => mergeLayerDownDoc(prev, layerId));
    logger.info('layer merged');
  }, []);

  const setActiveLayerId = useCallback((layerId) => {
    setDoc((prev) => selectLayerDoc(prev, layerId));
  }, []);

  const setFpsSafe = useCallback((v) => {
    const clamped = Math.max(MIN_FPS, Math.min(MAX_FPS, Number(v) || DEFAULT_FPS));
    setFps(clamped);
  }, []);

  const togglePlay = useCallback(() => {
    setPlaying((p) => !p);
  }, []);

  useEffect(() => {
    if (!playing || frames.length <= 1) {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }
    timerRef.current = setInterval(() => {
      setPreviewIdx((i) => (i + 1) % frames.length);
    }, 1000 / fps);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [playing, frames.length, fps]);

  useEffect(() => {
    setPreviewIdx(activeFrameIdx);
  }, [activeFrameIdx]);

  const getComposedPixels = useCallback((frameIdx) => {
    const frame = frames[frameIdx];
    if (!frame) return createPixelData(width, height, null);
    return composeFramePixels(frame, width, height);
  }, [frames, width, height]);

  const composedActive = useMemo(() => {
    return composeFramePixels(currentFrame, width, height);
  }, [currentFrame, width, height]);

  const composedPreview = useMemo(() => {
    return composeFramePixels(frames[previewIdx] || currentFrame, width, height);
  }, [frames, previewIdx, currentFrame, width, height]);

  return {
    width, height, resizeAll,
    frames, activeFrameIdx, setActiveFrameIdx,
    currentFrame, activeLayer, activeLayerId, setActiveLayerId,
    currentTool, setCurrentTool,
    currentColor, setCurrentColor,
    palette, setPalette,
    fps, setFps: setFpsSafe, MIN_FPS, MAX_FPS,
    playing, previewIdx, togglePlay,
    applyPixelTool, paintLine,
    addFrame, removeFrame, duplicateFrame,
    addLayer, removeLayer, toggleLayerVisible, renameLayer, mergeDown,
    getComposedPixels,
    composedActive, composedPreview
  };
}
