import { createBackendClient } from '@dontskb/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ReactNode } from 'react';
import { describe, expect, it } from 'vitest';

import { queryKeys } from '../../../../src/app/query-keys';
import { TagEditor } from '../../../../src/features/documents/tags/tag-editor';
import {
  createDocumentTagsApi,
  type DocumentTag,
  type DocumentTagsApi,
} from '../../../../src/features/documents/tags/use-document-tags';
import { deferred } from '../../../support/deferred';

function normalizedTag(name: string): DocumentTag {
  const displayName = name.trim();
  return {
    name: displayName,
    normalizedName: displayName.normalize('NFKC').toLocaleLowerCase(),
  };
}

class TestDocumentTagsApi implements DocumentTagsApi {
  documentTags: DocumentTag[] = [];
  workspaceTags: DocumentTag[] = [];
  readonly replacements: string[][] = [];
  listDocumentTagsImplementation: (() => Promise<readonly DocumentTag[]>) | undefined;
  listWorkspaceTagsImplementation: ((query?: string) => Promise<readonly DocumentTag[]>) | undefined;
  replaceImplementation: ((names: readonly string[]) => Promise<readonly DocumentTag[]>) | undefined;

  async listWorkspaceTags(query?: string): Promise<readonly DocumentTag[]> {
    if (this.listWorkspaceTagsImplementation !== undefined) {
      return this.listWorkspaceTagsImplementation(query);
    }
    const normalizedQuery = query?.trim().normalize('NFKC').toLocaleLowerCase() ?? '';
    return this.workspaceTags.filter(tag => tag.normalizedName.startsWith(normalizedQuery));
  }

  async listDocumentTags(): Promise<readonly DocumentTag[]> {
    return this.listDocumentTagsImplementation?.() ?? this.documentTags;
  }

  async replaceDocumentTags(_documentId: string, names: readonly string[]): Promise<readonly DocumentTag[]> {
    this.replacements.push([...names]);
    if (this.replaceImplementation !== undefined) {
      return this.replaceImplementation(names);
    }
    this.documentTags = names.map(normalizedTag);
    return this.documentTags;
  }
}

function renderEditor(api: DocumentTagsApi, extra?: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <TagEditor documentId="document-1" api={api} />
        {extra}
      </QueryClientProvider>,
    ),
  };
}

describe('TagEditor', () => {
  it('filters a complete tag page locally as the user types', async () => {
    const requests: string[] = [];
    const api = createDocumentTagsApi(
      createBackendClient('https://kb.test', async input => {
        const url = new URL((input as Request).url);
        if (url.pathname.startsWith('/api/v1/tags')) requests.push(url.pathname + url.search);
        if (url.pathname === '/api/v1/tags/by-name') {
          return Response.json({ code: 'not_found', desc: '不存在', data: null }, { status: 404 });
        }
        const data = url.pathname === '/api/v1/tags' ? [{ id: 'tag-1', name: 'Architecture' }] : [];
        return Response.json({ code: 'success', desc: '成功', data });
      }),
    );
    renderEditor(api);
    const input = await screen.findByRole('combobox', { name: '添加标签' });
    await userEvent.type(input, 'Arch');
    expect(await screen.findByRole('option', { name: 'Architecture' })).toBeVisible();
    expect(requests).toEqual(['/api/v1/tags?limit=100']);
  });

  it('rejects 51 code points before saving and accepts exactly 50', async () => {
    const api = new TestDocumentTagsApi();
    renderEditor(api);
    const input = await screen.findByRole('combobox', { name: '添加标签' });
    fireEvent.change(input, { target: { value: '🌱'.repeat(51) } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByRole('alert')).toHaveTextContent('50');
    expect(api.replacements).toEqual([]);
    fireEvent.change(input, { target: { value: '🌱'.repeat(50) } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(api.replacements).toEqual([['🌱'.repeat(50)]]));
  });

  it('invalidates cached tag lists and search results after removing a tag', async () => {
    const api = new TestDocumentTagsApi();
    api.documentTags = [normalizedTag('已关联')];
    const { queryClient } = renderEditor(api);
    const keys = [queryKeys.documents.allDocsTag('tag-id'), queryKeys.search.page('查询', null, { tags: ['已关联'] })];
    for (const key of keys) queryClient.setQueryData(key, ['document-1']);
    await userEvent.click(await screen.findByRole('button', { name: '移除标签：已关联' }));
    await waitFor(() => expect(api.replacements).toEqual([[]]));
    await waitFor(() => {
      for (const key of keys) expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
    });
  });

  it('distinguishes loading from an empty document and renders quiet removable chips', async () => {
    const api = new TestDocumentTagsApi();
    const loading = deferred<readonly DocumentTag[]>();
    api.listDocumentTagsImplementation = () => loading.promise;
    renderEditor(api);

    expect(screen.getByRole('status')).toHaveTextContent('正在加载标签');
    expect(screen.queryByText('暂无标签')).not.toBeInTheDocument();

    await act(async () => loading.resolve([normalizedTag('TypeScript')]));

    expect(await screen.findByText('TypeScript')).toBeVisible();
    expect(screen.getByRole('button', { name: '移除标签：TypeScript' })).toBeVisible();
    expect(screen.getByRole('combobox', { name: '添加标签' })).toBeVisible();
  });

  it('commits with Enter and comma without adding normalized duplicates', async () => {
    const api = new TestDocumentTagsApi();
    api.documentTags = [normalizedTag('TypeScript')];
    renderEditor(api);
    const input = await screen.findByRole('combobox', { name: '添加标签' });

    await userEvent.type(input, 'typescript{Enter}');
    expect(api.replacements).toEqual([]);
    expect(input).toHaveValue('');

    await userEvent.type(input, '知识库{Enter}');
    await screen.findByText('知识库');
    await userEvent.type(input, 'Research,');
    await screen.findByText('Research');

    expect(api.replacements).toEqual([
      ['TypeScript', '知识库'],
      ['TypeScript', '知识库', 'Research'],
    ]);
  });

  it('commits the raw input with Enter when prefix suggestions already exist', async () => {
    const api = new TestDocumentTagsApi();
    api.workspaceTags = [normalizedTag('Architecture')];
    renderEditor(api);
    const input = await screen.findByRole('combobox', { name: '添加标签' });

    await userEvent.type(input, 'Arc');
    expect(await screen.findByRole('option', { name: 'Architecture' })).toBeVisible();
    await userEvent.keyboard('{Enter}');

    expect(api.replacements).toEqual([['Arc']]);
    expect(await screen.findByText('Arc', { selector: '.tag-chip-label' })).toBeVisible();
  });

  it('commits the raw input when a deferred suggestion arrives before Enter', async () => {
    const api = new TestDocumentTagsApi();
    const suggestionResponse = deferred<readonly DocumentTag[]>();
    api.listWorkspaceTagsImplementation = async query => (query === undefined ? [] : suggestionResponse.promise);
    renderEditor(api);
    const input = await screen.findByRole('combobox', { name: '添加标签' });

    await userEvent.type(input, 'Arc');
    expect(screen.queryByRole('option')).not.toBeInTheDocument();
    await act(async () => suggestionResponse.resolve([normalizedTag('Architecture')]));
    expect(await screen.findByRole('option', { name: 'Architecture' })).toBeVisible();
    await userEvent.keyboard('{Enter}');

    expect(api.replacements).toEqual([['Arc']]);
    expect(await screen.findByText('Arc', { selector: '.tag-chip-label' })).toBeVisible();
  });

  it('clears an explicit suggestion selection when the query changes', async () => {
    const api = new TestDocumentTagsApi();
    api.workspaceTags = [normalizedTag('Architecture'), normalizedTag('Archive')];
    renderEditor(api);
    const input = await screen.findByRole('combobox', { name: '添加标签' });

    await userEvent.type(input, 'Arc');
    await screen.findByRole('option', { name: 'Architecture' });
    await userEvent.keyboard('{ArrowDown}');
    expect(input).toHaveAttribute('aria-activedescendant');

    await userEvent.type(input, 'h');
    await screen.findByRole('option', { name: 'Architecture' });
    expect(input).not.toHaveAttribute('aria-activedescendant');
    await userEvent.keyboard('{Enter}');

    expect(api.replacements).toEqual([['Arch']]);
  });

  it('uses a suggestion on Enter after explicit pointer activation', async () => {
    const api = new TestDocumentTagsApi();
    api.workspaceTags = [normalizedTag('Architecture'), normalizedTag('Archive')];
    renderEditor(api);
    const input = await screen.findByRole('combobox', { name: '添加标签' });

    await userEvent.type(input, 'Arc');
    const archive = await screen.findByRole('option', { name: 'Archive' });
    fireEvent.pointerMove(archive);
    expect(archive).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{Enter}');

    expect(api.replacements).toEqual([['Archive']]);
  });

  it('exposes keyboard and pointer accessible suggestions and Escape closes them', async () => {
    const api = new TestDocumentTagsApi();
    api.workspaceTags = [normalizedTag('Architecture'), normalizedTag('Archive')];
    renderEditor(api);
    const input = await screen.findByRole('combobox', { name: '添加标签' });

    await userEvent.click(input);
    await userEvent.type(input, 'arc');
    const listbox = await screen.findByRole('listbox', { name: '标签建议' });
    expect(input).toHaveAttribute('aria-expanded', 'true');
    expect(input).toHaveAttribute('aria-controls', listbox.id);
    for (const option of screen.getAllByRole('option')) {
      expect(option).toHaveAttribute('tabindex', '-1');
    }

    await userEvent.keyboard('{ArrowDown}');
    const [firstOption, secondOption] = screen.getAllByRole('option');
    expect(firstOption).toHaveAccessibleName('Architecture');
    expect(firstOption).toHaveAttribute('aria-selected', 'true');
    expect(secondOption).toHaveAttribute('aria-selected', 'false');
    expect(input).toHaveAttribute('aria-activedescendant', firstOption?.id);
    await userEvent.keyboard('{Enter}');
    expect(api.replacements).toEqual([['Architecture']]);
    expect(await screen.findByText('Architecture', { selector: '.tag-chip-label' })).toBeVisible();

    await userEvent.click(input);
    expect(document.activeElement).toBe(input);
    const remainingOption = await screen.findByRole('option');
    await userEvent.click(remainingOption);
    expect(document.activeElement).toBe(input);

    await userEvent.click(input);
    await userEvent.keyboard('{Escape}');
    expect(input).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('listbox', { name: '标签建议' })).not.toBeInTheDocument();
  });

  it('removes a chip explicitly and removes the last chip on empty Backspace', async () => {
    const api = new TestDocumentTagsApi();
    api.documentTags = [normalizedTag('First'), normalizedTag('Last')];
    renderEditor(api);

    await userEvent.click(await screen.findByRole('button', { name: '移除标签：First' }));
    await waitFor(() => expect(api.replacements).toEqual([['Last']]));
    const input = screen.getByRole('combobox', { name: '添加标签' });
    await userEvent.click(input);
    await userEvent.keyboard('{Backspace}');

    await waitFor(() => expect(api.replacements).toEqual([['Last'], []]));
    expect(screen.getByText('暂无标签')).toBeVisible();
  });

  it('updates optimistically, keeps sibling writing available, and rolls back a failed PUT', async () => {
    const api = new TestDocumentTagsApi();
    api.documentTags = [normalizedTag('Keep')];
    const replacement = deferred<readonly DocumentTag[]>();
    api.replaceImplementation = () => replacement.promise;
    renderEditor(api, <textarea aria-label="正文" />);
    const input = await screen.findByRole('combobox', { name: '添加标签' });

    await userEvent.type(input, 'Optimistic{Enter}');
    expect(await screen.findByText('Optimistic')).toBeVisible();
    const body = screen.getByRole('textbox', { name: '正文' });
    await userEvent.type(body, '仍可输入');
    expect(body).toHaveValue('仍可输入');

    await act(async () => replacement.reject(new Error('network unavailable')));

    expect(await screen.findByRole('alert')).toHaveTextContent('无法保存标签');
    expect(screen.getByText('Keep')).toBeVisible();
    expect(screen.queryByText('Optimistic')).not.toBeInTheDocument();
  });

  it('does not commit keyboard separators during an IME composition', async () => {
    const api = new TestDocumentTagsApi();
    renderEditor(api);
    const input = await screen.findByRole('combobox', { name: '添加标签' });
    fireEvent.change(input, { target: { value: '中文' } });

    fireEvent.compositionStart(input);
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(input, { key: ',', isComposing: true });
    expect(api.replacements).toEqual([]);
    expect(input).toHaveValue('中文');

    fireEvent.compositionEnd(input);
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(api.replacements).toEqual([['中文']]));
  });
});
