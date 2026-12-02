import { useCallback, useEffect, useRef } from 'react';
import { analyzeFontFile } from '@/lib/fontHelper';
import type { FontAnalysis, FontDefinition } from '@/lib/types';

let nextPreviewId = 0;

export const useFontFileProcessing = () => {
  const facesRef = useRef(new Map<string, FontFace>());
  const lifetimeRef = useRef(0);

  useEffect(() => {
    const faces = facesRef.current;

    return () => {
      lifetimeRef.current++;
      for (const face of faces.values()) document.fonts.delete(face);
      faces.clear();
    };
  }, []);

  const processAndLoadFont = useCallback(async (file: File, cached?: FontAnalysis) => {
    const lifetime = lifetimeRef.current;
    const { analysis, buffer } = cached
      ? { analysis: cached, buffer: await file.arrayBuffer() }
      : await analyzeFontFile(file);

    // 原始字族名稱僅用於顯示。每次註冊使用獨立的 CSS 字族名稱。
    const family = `fontflow-preview-${++nextPreviewId}`;
    const face = await new FontFace(family, buffer).load();

    if (lifetime !== lifetimeRef.current) {
      throw new DOMException('字型預覽已關閉', 'AbortError');
    }

    document.fonts.add(face);
    facesRef.current.set(family, face);
    return { analysis, font: { ...analysis, family } satisfies FontDefinition };
  }, []);

  const cleanupFont = useCallback((font: FontDefinition | null) => {
    if (!font) return;
    const face = facesRef.current.get(font.family);
    if (!face) return;

    document.fonts.delete(face);
    facesRef.current.delete(font.family);
  }, []);

  return { processAndLoadFont, cleanupFont };
};
