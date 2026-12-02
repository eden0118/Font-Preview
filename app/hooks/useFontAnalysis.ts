/**
 * useFontAnalysis Hook - 單一字型分析邏輯
 *
 * 功能：
 * - 管理上傳的字型狀態
 * - 執行字型檔案分析
 * - 動態載入字型至瀏覽器
 * - 錯誤處理與清理
 *
 * 狀態：
 * - currentFont: 目前分析的字型定義
 * - isAnalyzing: 是否正在分析
 * - uploadError: 上傳或分析的錯誤訊息
 *
 * 方法：
 * - processFont: 接收 File，執行分析並載入
 */

import { useState, useCallback, useRef } from 'react';
import { useFontFileProcessing } from './useFontFileProcessing';
import { useFontCache } from './useFontCache';
import { trackEvent, trackPerformance, trackError } from '@/lib/analytics';
import { FontDefinition } from '@/lib/types';

export const useFontAnalysis = () => {
  const [currentFont, setCurrentFont] = useState<FontDefinition | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const busyRef = useRef(false);

  const { processAndLoadFont, cleanupFont } = useFontFileProcessing();
  const { getCachedFont, setFontCache } = useFontCache({ maxSize: 20 });

  const processFont = useCallback(
    async (file: File) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setIsAnalyzing(true);
      setUploadError(null);

      const startTime = performance.now();
      trackEvent('font_uploaded', { fileName: file.name, fileSize: file.size });

      try {
        cleanupFont(currentFont);
        setCurrentFont(null);

        const cachedFont = getCachedFont(file);
        if (cachedFont) trackEvent('cache_hit', { fontName: cachedFont.name });
        else trackEvent('cache_miss', { fileName: file.name });

        // 快取只儲存分析結果，每次預覽仍需註冊新的字型資源。
        const { analysis, font: fontDef } = await processAndLoadFont(file, cachedFont ?? undefined);
        setCurrentFont(fontDef);
        if (cachedFont) return;
        setFontCache(file, analysis);

        // 4️⃣ 記錄分析完成事件
        const duration = performance.now() - startTime;
        trackPerformance('font_analysis', duration, {
          fontName: fontDef.name,
          glyphCount: fontDef.glyphCount,
        });
        trackEvent('font_analyzed', {
          fontName: fontDef.name,
          glyphCount: fontDef.glyphCount,
          tcScore: fontDef.coverage?.tc,
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        console.error(err);
        const errorMessage =
          err instanceof Error ? err.message : '字型檔案解析失敗。請嘗試其他 TTF/OTF/WOFF 檔案。';

        // 記錄錯誤事件
        trackError(
          'font_analysis_error',
          errorMessage,
          err instanceof Error ? err.stack : undefined
        );
        trackEvent('error_occurred', { errorType: 'font_analysis', message: errorMessage });

        setUploadError(errorMessage);
        setCurrentFont(null);
      } finally {
        busyRef.current = false;
        setIsAnalyzing(false);
      }
    },
    [currentFont, processAndLoadFont, cleanupFont, getCachedFont, setFontCache]
  );

  return {
    currentFont,
    isAnalyzing,
    uploadError,
    processFont,
  };
};
