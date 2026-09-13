// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { readPageMetadata, toCaptureInput } from '../../src/page-metadata';
it('extracts only bounded public metadata, keeping selection separate from private DOM', () => {
  document.head.innerHTML =
    '<title>文章</title><meta name="description" content="简介"><meta property="og:site_name" content="Example">';
  document.body.innerHTML = '<form><input value="private-form"></form><script>privateScript()</script><p>关键摘录</p>';
  const range = document.createRange();
  range.selectNodeContents(document.querySelector('p')!);
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);
  localStorage.setItem('private', 'private-storage');
  const page = readPageMetadata(document);
  expect(page).toEqual({
    url: location.href,
    title: '文章',
    description: '简介',
    siteName: 'Example',
    selection: '关键摘录',
  });
  expect(JSON.stringify(page)).not.toMatch(/private-form|privateScript|private-storage/);
});
it('falls back to title and hostname without metadata, clamps hostile oversized metadata', () => {
  document.head.innerHTML = '<title>Fallback</title>';
  window.getSelection()!.removeAllRanges();
  expect(readPageMetadata(document)).toMatchObject({
    title: 'Fallback',
    description: null,
    siteName: null,
    selection: null,
  });
  document.title = '😀'.repeat(400);
  expect([...readPageMetadata(document).title!]).toHaveLength(300);
});
it('prepares one frozen operation for link or selected quote, rejecting restricted URLs', () => {
  const page = {
    url: 'https://example.com/a',
    title: '文章',
    description: '简介',
    siteName: 'Example',
    selection: null,
  };
  expect(toCaptureInput(page, '备注', '11111111-1111-4111-8111-111111111111')).toMatchObject({
    rawText: '',
    source: 'extension',
    sourceUrl: page.url,
    note: '备注',
    browserPreview: { title: '文章' },
  });
  expect(toCaptureInput({ ...page, selection: '关键摘录' }, '', crypto.randomUUID())).toMatchObject({
    rawText: '关键摘录',
    sourceUrl: page.url,
  });
  for (const url of ['chrome://settings', 'file:///private', 'https://u:p@example.com'])
    expect(() => toCaptureInput({ ...page, url }, '', crypto.randomUUID())).toThrow('PAGE_UNAVAILABLE');
});
