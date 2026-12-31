import {
  scrollFocusFromViewable,
  scrollFocusMotionTarget,
  scrollFocusRoleFor,
} from '../ui/RecordList';
import type { Row } from '../ui/rows';

const moment = (key: string): Row =>
  ({
    kind: 'moment',
    key,
    tier: 0,
    gap: 0,
    material: { id: key },
  }) as Row;

const token = (item: Row, index: number, isViewable = true) =>
  ({ item, index, isViewable });

describe('scrollFocusFromViewable', () => {
  it('starts at the newest readable thought next to capture, ignoring callback order', () => {
    expect(
      scrollFocusFromViewable([
        token(moment('active'), 11),
        token(moment('below'), 10),
        token(moment('above'), 12),
      ])
    ).toEqual({
      activeKey: 'below',
      aboveKey: 'active',
      belowKey: null,
    });
  });

  it('advances to the next thought as the previous row leaves the reading edge', () => {
    const next = token(moment('next'), 1);
    expect(scrollFocusFromViewable([next, token(moment('latest'), 0)]).activeKey).toBe('latest');
    expect(scrollFocusFromViewable([next, token(moment('latest'), 0, false)]).activeKey).toBe('next');
  });

  it('leaves Capture behind and follows the measured reading position during a scroll', () => {
    const rows = ['recent', 'next', 'long', 'older', 'first'].map((key, index) => token(moment(key), index));
    const centers = new Map([['recent', 182], ['next', 226], ['long', 365], ['older', 510], ['first', 560]]);
    const at = (offset: number, height = 600) =>
      scrollFocusFromViewable(rows, { centers, offset, height, inset: 160 });
    expect(at(0).activeKey).toBe('recent');
    expect(at(24).activeKey).toBe('next');
    expect(at(143)).toEqual({ activeKey: 'first', aboveKey: null, belowKey: 'older' });
    expect(at(143, 180).activeKey).toBe('long');
  });

  it('ignores labels and non-viewable thoughts', () => {
    const label = { kind: 'bandLabel', key: 'label', label: 'today' } as Row;

    expect(
      scrollFocusFromViewable([
        token(label, 4),
        token(moment('hidden'), 5, false),
        token(moment('only'), 6),
      ])
    ).toEqual({ activeKey: 'only', aboveKey: null, belowKey: null });
  });

  it('keeps focus spacing within the measured row width', () => {
    expect(scrollFocusMotionTarget('active')).toEqual({ translateY: 0 });
    expect(scrollFocusMotionTarget('above')).toEqual({ translateY: -2 });
    expect(scrollFocusMotionTarget('below')).toEqual({ translateY: 2 });
    expect(scrollFocusMotionTarget('none')).toEqual({ translateY: 0 });
  });

  it('does not scale a selected row and its action buttons past the viewport', () => {
    const focus = { activeKey: 'active', aboveKey: 'above', belowKey: 'below' };
    expect(scrollFocusRoleFor('active', 'active', focus)).toBe('none');
    expect(scrollFocusRoleFor('active', 'another', focus)).toBe('none');
    expect(scrollFocusRoleFor('above', 'another', focus)).toBe('none');
    expect(scrollFocusMotionTarget(scrollFocusRoleFor('active', 'active', focus))).toEqual({
      translateY: 0,
    });
    expect(scrollFocusRoleFor('active', null, focus)).toBe('active');
  });
});
