/**
 * The record itself: one inverted, virtualized list.
 *
 * Inverted because the edge is at the bottom. `FlatList inverted` draws index 0 lowest and
 * starts scrolled to it, which is exactly the prototype's `column-reverse` scroller — the
 * newest material rests against the capture field and the record recedes upward.
 *
 * Virtualized because the record is unbounded. Every band the prototype draws is drawn, with
 * no caps and no "N more"; only the mounted window is bounded. That is the whole of
 * decision 2.1–2.2, and it is why the rows arrive pre-flattened: a band cannot be a list
 * item, because a band can be four hundred moments long.
 */

import { useRecordTheme } from './appearance';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  FlatList,
  Pressable,
  Text,
  View,
  type ListRenderItemInfo,
  type ListViewToken,
} from 'react-native';

import { HeldRow, MomentRow } from './MomentRow';
import { frame } from './tokens';
import { face, type } from './type';
import type { Row } from './rows';
import { yearBarHeight, type YearSummary } from '../model/bands';
import { dayLabel } from '../model/time';
import type { Material } from '../model/material';

export type RecordListProps = {
  rows: Row[];
  now: number;
  accessibilityHidden?: boolean;
  /** Phrases to highlight across every row for Find. */
  highlight?: (string | null)[];

  selectedId: string | null;
  justSavedId: string | null;
  editSecondsLeft: number;
  continuationOffer: { text: string } | null;
  playingId: string | null;
  heldIds: Set<string>;
  /** `id -> { length, startedAt }` for the D0 rows that belong to a Line. */
  lines: Record<string, { length: number; startedAt: number }>;

  onTapMoment: (material: Material, tier: number) => void;
  onPlay: (material: Material) => void;
  onContinue: (material: Material) => void;
  onHold: (material: Material) => void;
  onCorrect: (material: Material) => void;
  onRemove: (material: Material) => void;
  onAcceptContinuation: () => void;
  onRejectContinuation: () => void;
  onOpenYears: () => void;
  onStandInYear: (year: number) => void;

  renderReturn: () => React.ReactElement | null;
  renderFindEmpty: () => React.ReactElement | null;

  /**
   * How far the keyboard has raised the floor. The record's viewport contracts by exactly
   * this much — it does not scroll, slide or get covered.
   *
   * Because the list is inverted, index 0 stays pinned to the bottom of whatever viewport
   * it is given. Contracting the viewport therefore keeps the newest material against the
   * edge and leaves the scroll offset untouched, so there is nothing to restore afterwards
   * and nothing jumps.
   */
  keyboardInset: Animated.Value;

  /** Whether the edge has a circle to talk into. The empty record only offers what exists. */
  voice?: boolean;

  /**
   * How much room the edge is taking right now, measured rather than assumed.
   *
   * `frame.bottom` is the height of the quietest possible edge — one empty row. The edge
   * grows with every notice stacked above it and with every line the capture field gains,
   * and it is opaque and in front, so reserving the constant meant the newest material was
   * simply covered: a moment would be cut off mid-line with the undo notice sitting under
   * the cut. Measuring it is the whole fix; nothing here scrolls or jumps.
   */
  edgeHeight?: number;
  /** Clear the measured settings hint when Dynamic Type makes it wrap. */
  topInset?: number;
  /** Shared with the handle so the viewport stays below it throughout the gesture. */
  pullOffset?: Animated.Value;
};

export type ScrollFocus = {
  activeKey: string | null;
  aboveKey: string | null;
  belowKey: string | null;
};

type VisibleRow = Pick<ListViewToken, 'index' | 'isViewable'> & { item: Row };

const noScrollFocus: ScrollFocus = {
  activeKey: null,
  aboveKey: null,
  belowKey: null,
};

/**
 * Pick the middle visible thought and its immediate visual neighbours.
 *
 * The list is inverted, so a larger data index is above the active thought and a smaller
 * index is below it. Labels and utility rows never take focus away from a thought.
 */
export function scrollFocusFromViewable(
  viewableItems: ReadonlyArray<VisibleRow>
): ScrollFocus {
  const moments = viewableItems
    .filter(
      (token): token is typeof token & { index: number } =>
        token.isViewable === true && token.index !== null && token.item.kind === 'moment'
    )
    .sort((a, b) => a.index - b.index);

  if (moments.length === 0) return noScrollFocus;

  const activeIndex = Math.floor((moments.length - 1) / 2);

  return {
    activeKey: moments[activeIndex].item.key,
    aboveKey: moments[activeIndex + 1]?.item.key ?? null,
    belowKey: moments[activeIndex - 1]?.item.key ?? null,
  };
}

type ScrollFocusRole = 'none' | 'active' | 'above' | 'below';

/**
 * Selected controls keep their normal positions while the surrounding material recedes.
 */
export function scrollFocusRoleFor(
  key: string,
  selectedId: string | null,
  focus: ScrollFocus
): ScrollFocusRole {
  if (key === selectedId) return 'none';
  if (key === focus.activeKey) return 'active';
  if (key === focus.aboveKey) return 'above';
  if (key === focus.belowKey) return 'below';
  return 'none';
}

/**
 * Keep the row's measured width. Scaling its parent after text layout clipped the right
 * edge; focus is carried by ink and vertical spacing instead.
 */
export function scrollFocusMotionTarget(role: ScrollFocusRole) {
  return {
    translateY: role === 'above' ? -6 : role === 'below' ? 6 : 0,
  };
}

function ScrollFocusMotion({
  role,
  children,
}: {
  role: ScrollFocusRole;
  children: React.ReactNode;
}) {
  const initial = scrollFocusMotionTarget(role);
  const translateY = useRef(new Animated.Value(initial.translateY)).current;

  useEffect(() => {
    const target = scrollFocusMotionTarget(role);
    const spring = {
      damping: 24,
      stiffness: 190,
      mass: 0.65,
      useNativeDriver: true,
    } as const;

    Animated.spring(translateY, {
      ...spring,
      toValue: target.translateY,
    }).start();
  }, [role, translateY]);

  return (
    <Animated.View
      style={{
        zIndex: role === 'active' ? 1 : 0,
        transform: [{ translateY }],
      }}
    >
      {children}
    </Animated.View>
  );
}

export function RecordList(props: RecordListProps) {
  const { ink, bandLabel } = useRecordTheme();

  const [scrollFocus, setScrollFocus] = useState<ScrollFocus>(noScrollFocus);
  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 10 }).current;
  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: VisibleRow[] }) => {
      const next = scrollFocusFromViewable(viewableItems);
      setScrollFocus((current) =>
        current.activeKey === next.activeKey &&
        current.aboveKey === next.aboveKey &&
        current.belowKey === next.belowKey
          ? current
          : next
      );
    }
  ).current;

  const renderItem = useCallback(
    ({ item, index }: ListRenderItemInfo<Row>) => {
      switch (item.kind) {
        case 'return':
          return props.renderReturn();

        case 'findEmpty':
          return props.renderFindEmpty();

        case 'held':
          return (
            <HeldRow
              material={item.material}
              dayLabel={dayLabel(item.material.at, props.now)}
              onOpen={() => props.onTapMoment(item.material, 0)}
              onRelease={() => props.onHold(item.material)}
            />
          );

        case 'empty':
          return (
            <Text
              style={type({
                size: 20,
                width: 100,
                lineHeight: 1.3,
                tracking: -0.01,
                color: ink.meta,
              })}
            >
              {props.voice === false
                ? 'type anything. it lands here, and stays.'
                : 'type anything, or hold the circle and talk. slide up to lock it.'}
            </Text>
          );

        case 'moment': {
          const focusRole = scrollFocusRoleFor(item.key, props.selectedId, scrollFocus);

          // Indices increase upwards in the inverted list. Headers and full-size
          // rows keep their own hit areas at the ends of each compact run.
          const above = props.rows[index + 1];
          const below = props.rows[index - 1];
          const offset = (row: Row) => scrollFocusMotionTarget(
            scrollFocusRoleFor(row.key, props.selectedId, scrollFocus)
          ).translateY;
          const neighbours = item.tier > 0 ? {
            offset: scrollFocusMotionTarget(focusRole).translateY,
            above: above?.kind === 'moment' && above.tier > 0 ? { gap: above.gap, offset: offset(above) } : null,
            below: below?.kind === 'moment' && below.tier > 0 ? { offset: offset(below) } : null,
          } : undefined;
          const moment = (
            <MomentRow
              material={item.material}
              tier={item.tier}
              gap={item.gap}
              compactNeighbours={neighbours}
              focused={focusRole === 'active'}
              now={props.now}
              highlight={props.highlight}
              selected={props.selectedId === item.material.id}
              justSaved={props.justSavedId === item.material.id}
              editSecondsLeft={props.editSecondsLeft}
              continuationOffer={
                props.justSavedId === item.material.id ? props.continuationOffer : null
              }
              playing={props.playingId === item.material.id}
              held={props.heldIds.has(item.material.id)}
              lineLength={props.lines[item.material.id]?.length}
              lineStartedAt={props.lines[item.material.id]?.startedAt}
              onTap={() => props.onTapMoment(item.material, item.tier)}
              onPlay={() => props.onPlay(item.material)}
              onContinue={() => props.onContinue(item.material)}
              onHold={() => props.onHold(item.material)}
              onCorrect={() => props.onCorrect(item.material)}
              onRemove={() => props.onRemove(item.material)}
              onAcceptContinuation={props.onAcceptContinuation}
              onRejectContinuation={props.onRejectContinuation}
            />
          );
          return neighbours ? moment : <ScrollFocusMotion role={focusRole}>{moment}</ScrollFocusMotion>;
        }

        case 'bandLabel':
          return (
            <Pressable
              onPress={item.opensYears ? props.onOpenYears : undefined}
              disabled={!item.opensYears}
              accessibilityRole={item.opensYears ? 'button' : 'header'}
            >
              <Text
                style={{
                  fontFamily: face(90),
                  fontSize: bandLabel.size,
                  color: bandLabel.color,
                  letterSpacing: bandLabel.letterSpacing,
                  textTransform: 'uppercase',
                  marginBottom: bandLabel.marginBottom,
                }}
              >
                {item.label}
              </Text>
            </Pressable>
          );

        case 'years':
          return <YearsBand years={item.years} onPress={props.onStandInYear} />;

        case 'begins':
          return (
            <Text
              style={[
                type({ size: 12, width: 90, color: bandLabel.color }),
                { marginBottom: 22 },
              ]}
            >
              {`the record begins here · ${item.label}`}
            </Text>
          );
      }
    },
    [props, scrollFocus, ink, bandLabel]
  );

  const top = Math.max(frame.top, props.topInset ?? frame.top);

  return (
    // The viewport clears the settings handle above and the keyboard below. The list inside
    // simply fills it, so its scroll offset is never touched.
    <Animated.View
      testID="record-viewport"
      accessibilityElementsHidden={props.accessibilityHidden}
      importantForAccessibility={props.accessibilityHidden ? 'no-hide-descendants' : 'auto'}
      style={{
        position: 'absolute',
        // Full width, with the gutter as content padding rather than as the viewport's
        // edge. A scroll view clips to its bounds, so a selected row's wash — which is
        // meant to bleed past the words and read as a band of the surface — was being cut
        // off exactly at the text, leaving a rectangle with the words jammed against it.
        // Inside the padding it has somewhere to bleed into.
        left: 0,
        right: 0,
        top: props.pullOffset ? Animated.add(top, props.pullOffset) : top,
        overflow: 'hidden',
        bottom: Animated.add(
          props.keyboardInset,
          new Animated.Value(Math.max(frame.bottom, props.edgeHeight ?? frame.bottom))
        ),
      }}
    >
      <FlatList
        inverted
        data={props.rows}
        renderItem={renderItem}
        keyExtractor={keyOf}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: frame.side }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        // Dragging down through the record puts the keyboard away, tracking the finger.
        keyboardDismissMode="interactive"
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={viewabilityConfig}
        // Tuned so a chunk is always measured before it can be seen. The record is arranged
        // by distance and standing re-measures from where you stand, so it cannot be paged —
        // the whole thing is in the list and only the window is mounted.
        initialNumToRender={24}
        maxToRenderPerBatch={24}
        windowSize={11}
        updateCellsBatchingPeriod={40}
        removeClippedSubviews
      />
    </Animated.View>
  );
}

const keyOf = (row: Row) => row.key;

/**
 * The years band inside the record: a row per year with its months as density bars.
 *
 * The bars are absolute, not scaled to each year's own busiest month, so a bar means the
 * same thing in 2021 as in 2026 and the years are comparable at a glance.
 */
function YearsBand({
  years,
  onPress,
}: {
  years: YearSummary[];
  onPress: (year: number) => void;
}) {
  const { ink, bandLabel, rule } = useRecordTheme();

  return (
    <View style={{ marginBottom: 16 }}>
      {/* Newest year lowest, matching the band's own reversal. */}
      {[...years].reverse().map((y) => (
        <Pressable
          key={y.y}
          onPress={() => onPress(y.y)}
          style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 12, marginBottom: 6 }}
          accessibilityRole="button"
          accessibilityLabel={`${y.y}, ${y.count} moments`}
        >
          <Text style={type({ size: 12, width: 90, color: bandLabel.color })}>{y.y}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: 12 }}>
            {y.months.map((count, i) => (
              <View
                key={i}
                style={{
                  width: 4,
                  height: yearBarHeight.inline(count),
                  backgroundColor: count ? ink.faint : rule.line,
                }}
              />
            ))}
          </View>
          <Text
            style={[type({ size: 12, width: 90, color: ink.meta }), { marginLeft: 'auto' }]}
          >
            {y.count}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
