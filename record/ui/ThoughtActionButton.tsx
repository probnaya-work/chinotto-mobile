import React from 'react';
import { Pressable, Text, useWindowDimensions } from 'react-native';
import { useRecordTheme } from './appearance';
import { face } from './type';

export function ThoughtActionButton({
  label,
  filled,
  narrow,
  quiet,
  onPress,
}: {
  label: string;
  filled?: boolean;
  narrow?: boolean;
  quiet?: boolean;
  onPress?: () => void;
}) {
  const { ink, agency } = useRecordTheme();
  const { fontScale } = useWindowDimensions();

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label === '×' ? 'remove' : label}
      style={({ pressed }) => ({
        opacity: pressed ? 0.7 : 1,
        flexGrow: narrow ? 0 : 1,
        flexBasis: narrow ? undefined : 80 * fontScale,
        minWidth: 48,
        width: narrow ? 48 : undefined,
        minHeight: 48,
        paddingVertical: 10,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: filled ? agency.ink : 'transparent',
        borderWidth: filled ? 0 : 1,
        borderColor: ink.faint,
      })}
    >
      <Text
        style={{
          fontFamily: face(92, { weight: agency.weight }),
          fontSize: 16,
          color: filled ? agency.ground : quiet ? ink.meta : agency.ink,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
