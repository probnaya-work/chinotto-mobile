import { inlineLinks, readableLinkedText, webLink } from '../model/inlineLinks';
import { entryToShare } from '../../sync/contactSharing';

it('keeps three title/destination pairs in a shared body and renders their labels', () => {
  const body = '[First](https://one.test/a)\n[Second](https://two.test/b?q=1&x=2)\n[Third](https://three.test/c)';
  expect(readableLinkedText(entryToShare('id', body).body)).toBe('First\nSecond\nThird');
  expect(inlineLinks(body).filter(run => run.href).map(run => run.href)).toEqual([
    'https://one.test/a', 'https://two.test/b?q=1&x=2', 'https://three.test/c',
  ]);
});

it('preserves ordinary text and punctuation around bare URLs', () => {
  const text = 'Read (https://example.test/a_(b)), then https://other.test/x.';
  expect(readableLinkedText(text)).toBe(text);
  expect(inlineLinks(text).filter(run => run.href).map(run => run.href)).toEqual([
    'https://example.test/a_(b)', 'https://other.test/x',
  ]);
  expect(readableLinkedText('No links. [Just text] 🥐')).toBe('No links. [Just text] 🥐');
});

it('supports escaped labels, unicode and encoded parentheses without allowing executable schemes', () => {
  expect(readableLinkedText('[Лёша \\[read\\]](https://example.test/a%28b%29)')).toBe('Лёша [read]');
  expect(inlineLinks('[unsafe](javascript:alert(1))').some(run => run.href)).toBe(false);
  expect(webLink('https://user:password@example.test')).toBeNull();
  expect(webLink('https://')).toBeNull();
});
