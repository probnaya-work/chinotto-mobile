import { readFileSync } from 'fs';
import { join } from 'path';
import { runInNewContext } from 'vm';
import { readShareDelivery } from '../record/share';

const source = readFileSync(join(__dirname, '../ios/expo-sharing-extension/SafariPreprocessing.js'), 'utf8');

function fromSafari(selection: string, field?: object) {
  let page!: { url: string; title: string; selectedText: string };
  const context = {
    document: { URL: 'https://example.com/article', title: 'The page title', activeElement: field },
    window: { getSelection: () => ({ toString: () => selection }) },
    complete: (result: typeof page) => { page = result; },
  };
  runInNewContext('"use strict";\n' + source + '\nExtensionPreprocessingJS.run({ completionFunction: complete });', context);
  return readShareDelivery({ id: 'delivery', capturedAtMs: 1, url: page.url,
    title: page.title, texts: page.selectedText ? [page.selectedText] : [] });
}

it('keeps a page title as metadata when Safari shares the whole page', () => {
  expect(fromSafari('')).toEqual({ url: 'https://example.com/article', title: 'The page title',
    selectedText: null, text: null });
});

it('preserves a real selection even when its words equal the page title', () => {
  expect(fromSafari('The page title')?.selectedText).toBe('The page title');
});

it('keeps a long text-field selection in full, including its last characters', () => {
  const text = 'BEGIN\n' + 'Long original passage.\n'.repeat(800) + 'END';
  expect(fromSafari('', { tagName: 'TEXTAREA', value: text, selectionStart: 0,
    selectionEnd: text.length })?.selectedText).toBe(text);
});

it('does not read a focused password field during page sharing', () => {
  expect(fromSafari('', { tagName: 'INPUT', type: 'password', selectionStart: 0,
    selectionEnd: 8, get value() { throw new Error('password must not be read'); } })?.selectedText).toBeNull();
});
