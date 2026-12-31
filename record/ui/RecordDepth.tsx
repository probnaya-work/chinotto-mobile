import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Animated, View, type FlatListProps } from 'react-native';

import type { Row } from './rows';

export const ReadingWindow = createContext<{
  scroll: Animated.Value;
  height: number;
  inset: number;
  centers: Map<string, number>;
} | null>(null);
const RowCenter = createContext<number | null>(null);

type CellProps = React.ComponentProps<NonNullable<FlatListProps<Row>['CellRendererComponent']>>;

// Cell coordinates belong to the list content, unlike the text's local frame.
// Preserve FlatList's inversion, measurement callback and focus handling.
export function RecordCell({ children, style, onLayout, onFocusCapture, cellKey }: CellProps) {
  const centers = useContext(ReadingWindow)?.centers;
  const [center, setCenter] = useState<number | null>(null);
  useEffect(() => {
    if (!centers || center === null) return;
    centers.set(cellKey, center);
    return () => { centers.delete(cellKey); };
  }, [centers, cellKey, center]);
  return (
    <View style={style} onFocusCapture={onFocusCapture} onLayout={event => {
      onLayout?.(event);
      const { y, height } = event.nativeEvent.layout;
      setCenter(y + height / 2);
    }}>
      <RowCenter.Provider value={center}>{children}</RowCenter.Provider>
    </View>
  );
}

// In this inverted list the centre is measured up from the capture edge.
// Interpolate against scroll offset on the native thread, never the row index.
export function depthRange(center: number, height: number, size: number) {
  return {
    inputRange: [center - height * 0.96, center - height * 0.54],
    outputRange: [Math.min(1, 16 / size), 1],
    extrapolate: 'clamp' as const,
  };
}

export function useReadingScale(size: number) {
  const window = useContext(ReadingWindow);
  const center = useContext(RowCenter);
  return useMemo(() => {
    if (!window || center === null || window.height <= 0 || size <= 16) return null;
    return window.scroll.interpolate(depthRange(center - window.inset, window.height, size));
  }, [window, center, size]);
}
