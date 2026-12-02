/**
 * useFontComparison Hook - 多字型並排比較邏輯
 *
 * 功能：
 * - 管理最多 3 個字型的比較插槽
 * - 逐個分析上傳的字型
 * - 動態載入多個字型至瀏覽器
 * - 支援字型移除
 *
 * 狀態：
 * - comparisonSlots: 3 個比較插槽的字型陣列
 * - analysingId: 目前正在分析的插槽 ID
 * - uploadError: 分析錯誤訊息
 *
 * 使用場景：
 * - 比較頁面需要並排展示多個字型
 * - 快速判斷哪個字型最適合繁體中文
 */

import { useState, useCallback, useRef } from 'react';
import { useFontFileProcessing } from './useFontFileProcessing';
import { FontDefinition } from '@/lib/types';

interface ComparisonSlot {
  id: string;
  font: FontDefinition | null;
}

export const useFontComparison = (initialSlots: ComparisonSlot[] = []) => {
  const [comparisonSlots, setComparisonSlots] = useState<ComparisonSlot[]>(
    initialSlots.length > 0
      ? initialSlots
      : [
          { id: '1', font: null },
          { id: '2', font: null },
          { id: '3', font: null },
        ]
  );
  const [analysingId, setAnalysingId] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const busyRef = useRef(false);

  const { processAndLoadFont, cleanupFont } = useFontFileProcessing();

  const processFont = useCallback(
    async (file: File) => {
      if (busyRef.current) return;
      const emptySlot = comparisonSlots.find((item) => item.font === null);
      if (!emptySlot) {
        setUploadError('比較欄位已滿，請先移除一個字型。');
        return;
      }

      busyRef.current = true;
      setAnalysingId('main');
      setUploadError(null);

      try {
        const { font } = await processAndLoadFont(file);
        setComparisonSlots((prev) =>
          prev.map((item) => (item.id === emptySlot.id ? { ...item, font } : item))
        );
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        console.error(err);
        const errorMessage =
          err instanceof Error ? err.message : '字型檔案解析失敗。請嘗試其他 TTF/OTF/WOFF 檔案。';
        setUploadError(errorMessage);
      } finally {
        busyRef.current = false;
        setAnalysingId(null);
      }
    },
    [comparisonSlots, processAndLoadFont]
  );

  const removeFont = useCallback(
    (slotId: string) => {
      cleanupFont(comparisonSlots.find((item) => item.id === slotId)?.font ?? null);
      setComparisonSlots((prev) =>
        prev.map((item) => (item.id === slotId ? { ...item, font: null } : item))
      );
      setUploadError(null);
    },
    [comparisonSlots, cleanupFont]
  );

  return {
    comparisonSlots,
    analysingId,
    uploadError,
    processFont,
    removeFont,
  };
};
