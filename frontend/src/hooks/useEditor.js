import { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { DEFAULT_FPS, MIN_FPS, MAX_FPS, DEFAULT_PALETTE, TOOL_PENCIL } from '../constants/index.js';
import { createPixelData, generateId } from '../utils/pixel.js';
import * as state from '../state/editorState.js';
import { composeFramePixels } from '../utils/compose.js';
import { logger } from '../utils/logger.js';

// React 接入层：文档状态（画布/帧/图层/选中）全部委托给纯状态模块，
// Hook 只负责 React 状态接入与播放计时。
export function useEditor(initialWidth, initialHeight, options = {}) {
  const ids = options.generateId || generateId;
  const [doc, setDoc] = useState(() => state.createDocument(initialWidth, initialHeight, ids));
  const [currentTool, setCurrentTool] = useState(TOOL_PENCIL);
  const [currentColor, setCurrentColor] = useState(DEFAULT_PALETTE[0]);
  const [palette, setPalette] = useState(DEFAULT_PALETTE);
  const [fps, setFps] = useState(DEFAULT_FPS);
  const [playing, setPlaying] = useState(false);
  const [previewIdx, setPreviewIdx] = useState(0);

  const timerRef = useRef(null);

  const { width, height, frames, activeFrameIdx, activeLayerId } = doc;
  const currentFrame = frames[activeFrameIdx];

  const activeLayer = useMemo(() => {
    return currentFrame.layers.find(l => l.id === activeLayerId) || currentFrame.layers[0];
  }, [currentFrame, activeLayerId]);

  const setActiveFrameIdx = useCallback((idx) => {
    setDoc(prev => state.selectFrame(prev, idx));
  }, []);

  const setActiveLayerId = useCallback((layerId) => {
    setDoc(prev => state.selectLayer(prev, layerId));
  }, []);

  const resizeAll = useCallback((newW, newH) => {
    setDoc(prev => state.resizeDocument(prev, newW, newH));
  }, []);

  const applyPixelTool = useCallback((x, y) => {
    setDoc(prev => state.applyToolAt(prev, x, y, { tool: currentTool, color: currentColor }));
  }, [currentTool, currentColor]);

  // 一条连续线段只提交一次文档更新
  const paintLine = useCallback((x0, y0, x1, y1) => {
    setDoc(prev => state.applyLine(prev, x0, y0, x1, y1, { tool: currentTool, color: currentColor }));
  }, [currentTool, currentColor]);

  const addFrame = useCallback(() => {
    setDoc(prev => state.addFrame(prev, ids));
    logger.info('frame added');
  }, [ids]);

  const removeFrame = useCallback((idx) => {
    setDoc(prev => state.removeFrame(prev, idx));
    logger.info('frame removed');
  }, []);

  const duplicateFrame = useCallback((idx) => {
    setDoc(prev => state.duplicateFrame(prev, idx, ids));
    logger.info('frame duplicated');
  }, [ids]);

  const addLayer = useCallback(() => {
    setDoc(prev => state.addLayer(prev, ids));
    logger.info('layer added');
  }, [ids]);

  const removeLayer = useCallback((layerId) => {
    setDoc(prev => state.removeLayer(prev, layerId));
  }, []);

  const toggleLayerVisible = useCallback((layerId) => {
    setDoc(prev => state.toggleLayerVisible(prev, layerId));
  }, []);

  const renameLayer = useCallback((layerId, name) => {
    setDoc(prev => state.renameLayer(prev, layerId, name));
  }, []);

  const mergeDown = useCallback((layerId) => {
    setDoc(prev => state.mergeDown(prev, layerId));
    logger.info('layer merged');
  }, []);

  const setFpsSafe = useCallback((v) => {
    const clamped = Math.max(MIN_FPS, Math.min(MAX_FPS, Number(v) || DEFAULT_FPS));
    setFps(clamped);
  }, []);

  const togglePlay = useCallback(() => {
    setPlaying(p => !p);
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
      setPreviewIdx(i => (i + 1) % frames.length);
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
