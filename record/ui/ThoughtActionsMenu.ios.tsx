import React from 'react';
import { Button, Divider, Host, Image, Menu } from '@expo/ui/swift-ui';
import { accessibilityLabel, buttonStyle, contentShape, frame, shapes } from '@expo/ui/swift-ui/modifiers';
import { useRecordTheme } from './appearance';
import type { ThoughtActionsMenuProps } from './ThoughtActionsMenu';

const symbols = { reminder: 'bell', quiet: 'book', connection: 'link', ai: 'text.bubble', share: 'person.2' } as const;
const triggerFrame = frame({ width: 44, height: 44 });
const triggerModifiers = [triggerFrame, contentShape(shapes.rectangle())];
const menuModifiers = [buttonStyle('plain'), accessibilityLabel('thought actions')];

export function ThoughtActionsMenu({ actions }: ThoughtActionsMenuProps) {
  const { mode, ink } = useRecordTheme();
  const items: React.ReactElement[] = [];
  let previousGroup: number | undefined;
  for (const action of actions) {
    const group = action.id === 'share' ? 2 : action.id === 'connection' || action.id === 'ai' ? 1 : 0;
    if (previousGroup !== undefined && group !== previousGroup) {
      items.push(<Divider key={'before-' + action.id} />);
    }
    items.push(<Button key={action.id} label={action.label} systemImage={symbols[action.id]} onPress={action.onPress} />);
    previousGroup = group;
  }
  return (
    <Host colorScheme={mode} style={{ width: 44, height: 44 }}>
      <Menu
        label={
          <Image systemName="ellipsis" size={19} color={ink.far}
            modifiers={triggerModifiers} />
        }
        modifiers={menuModifiers}
      >
        {items}
      </Menu>
    </Host>
  );
}
