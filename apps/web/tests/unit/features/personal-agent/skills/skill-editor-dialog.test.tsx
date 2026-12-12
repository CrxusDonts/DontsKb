import { BackendApiError, createBackendClient, UPSTREAM_TIMEOUT_MESSAGE } from '@dontskb/api-client';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type AgentSkillDetail,
  type AgentSkillFile,
  type AgentSkillsApi,
  createAgentSkillsApi,
} from '../../../../../src/features/personal-agent/skills/agent-skills-api';
import { SkillEditorDialog } from '../../../../../src/features/personal-agent/skills/skill-editor-dialog';
import { formatSkillBytes, utf8ByteLength } from '../../../../../src/features/personal-agent/skills/skill-frontmatter';

afterEach(() => {
  cleanup();
});

const SAMPLE_SKILL_MD =
  '---\nname: weekly-report\ndescription: 汇总本周工作产出与风险项\n---\n\n# 周报步骤\n\n按模块列出进展。';

const SAMPLE_DETAIL: AgentSkillDetail = {
  id: 'skill-1',
  name: 'weekly-report',
  description: '汇总本周工作产出与风险项',
  builtin: false,
  enabled: true,
  sourceKind: 'manual',
  sourceRef: null,
  fileCount: 2,
  skillMd: SAMPLE_SKILL_MD,
  files: [
    { path: 'references/a.md', size: 100, sha256: 'a'.repeat(64) },
    { path: 'references/b.md', size: 250, sha256: 'b'.repeat(64) },
  ],
  revision: 4,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-02T00:00:00Z',
};

function makeApi(overrides: Partial<AgentSkillsApi> = {}): AgentSkillsApi {
  return {
    list: vi.fn(async () => []),
    get: vi.fn(async () => SAMPLE_DETAIL),
    getFile: vi.fn<AgentSkillsApi['getFile']>(async (_skillId, path) => ({
      path,
      content: path === 'references/a.md' ? '# 文件 A 原文' : '# 文件 B 原文',
      size: path === 'references/a.md' ? 100 : 250,
      sha256: path === 'references/a.md' ? 'a'.repeat(64) : 'b'.repeat(64),
    })),
    create: vi.fn<AgentSkillsApi['create']>(async () => SAMPLE_DETAIL),
    update: vi.fn<AgentSkillsApi['update']>(async (_id, payload) => ({
      ...SAMPLE_DETAIL,
      skillMd: payload.skillMd,
      revision: SAMPLE_DETAIL.revision + 1,
    })),
    setEnabled: vi.fn<AgentSkillsApi['setEnabled']>(async () => SAMPLE_DETAIL),
    remove: vi.fn<AgentSkillsApi['remove']>(async () => undefined),
    inspectUrl: vi.fn<AgentSkillsApi['inspectUrl']>(async () => ({
      sourceType: 'github_repo' as const,
      canonicalUrl: 'https://github.com/acme/repo',
      skills: [],
    })),
    importUrl: vi.fn<AgentSkillsApi['importUrl']>(async () => SAMPLE_DETAIL),
    importFile: vi.fn<AgentSkillsApi['importFile']>(async () => SAMPLE_DETAIL),
    ...overrides,
  };
}

function openFilesTab(dialog: HTMLElement) {
  const tab = within(dialog).getByRole('tab', { name: /附带文件/ });
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
}

describe('createAgentSkillsApi 1B contract', () => {
  it('calls GET /files?path=... and omits empty fileUpserts/fileDeletes on PUT update', async () => {
    const requests: Array<{ url: string; method: string; body: unknown }> = [];
    const fetchMock: typeof fetch = async input => {
      const req = input instanceof Request ? input : new Request(input);
      const body = req.method === 'PUT' ? await req.json() : null;
      requests.push({ url: req.url, method: req.method, body });
      if (req.method === 'GET' && req.url.includes('/files')) {
        return Response.json({
          code: 'success',
          desc: '成功',
          data: {
            path: 'references/guide.md',
            content: '# Guide',
            size: 7,
            sha256: 'a'.repeat(64),
          },
        });
      }
      return Response.json({ code: 'success', desc: '成功', data: SAMPLE_DETAIL });
    };
    const client = createBackendClient('https://kb.test', fetchMock);
    const api = createAgentSkillsApi(client, fetchMock, 'https://kb.test');

    const controller = new AbortController();
    const file = await api.getFile('skill-1', 'references/guide.md', controller.signal);
    expect(file.content).toBe('# Guide');
    expect(requests[0]).toMatchObject({
      method: 'GET',
      url: 'https://kb.test/api/v1/agent/skills/skill-1/files?path=references%2Fguide.md',
    });

    await api.update(
      'skill-1',
      { baseRevision: 4, skillMd: SAMPLE_SKILL_MD, enabled: true, fileUpserts: [], fileDeletes: [] },
      controller.signal,
    );
    expect(requests[1]?.method).toBe('PUT');
    expect(requests[1]?.body).toEqual({
      baseRevision: 4,
      skillMd: SAMPLE_SKILL_MD,
      enabled: true,
    });
    expect(requests[1]?.body).not.toHaveProperty('fileUpserts');
    expect(requests[1]?.body).not.toHaveProperty('fileDeletes');
    expect(requests[1]?.body).not.toHaveProperty('files');
  });

  it('maps non-JSON 504/524 HTML responses on importFile to upstream_timeout BackendApiError', async () => {
    for (const status of [504, 524] as const) {
      const transport: typeof fetch = async () =>
        new Response(`<html>${status} Timeout</html>`, {
          status,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      const client = createBackendClient('https://kb.test', transport);
      const api = createAgentSkillsApi(client, transport, 'https://kb.test');
      const file = new File(['---\nname: demo\ndescription: demo\n---\n\nbody'], 'SKILL.md', {
        type: 'text/markdown',
      });
      await expect(api.importFile(file)).rejects.toMatchObject({
        status,
        code: 'upstream_timeout',
        desc: UPSTREAM_TIMEOUT_MESSAGE,
        message: UPSTREAM_TIMEOUT_MESSAGE,
      });
    }
  });
});

describe('SkillEditorDialog 1B lazy loading & incremental updates', () => {
  it('loads lightweight manifest without calling getFile and calculates live UTF-8 byte budget', async () => {
    const api = makeApi();
    render(<SkillEditorDialog api={api} skillId="skill-1" onClose={vi.fn()} />);

    const dialog = await screen.findByRole('dialog', { name: /编辑技能 · weekly-report/ });
    await within(dialog).findByDisplayValue('weekly-report');
    expect(api.get).toHaveBeenCalledWith('skill-1', expect.any(AbortSignal));
    expect(api.getFile).not.toHaveBeenCalled();

    const initialTotal = utf8ByteLength(SAMPLE_SKILL_MD) + 100 + 250;
    openFilesTab(dialog);
    await waitFor(() =>
      expect(api.getFile).toHaveBeenCalledWith('skill-1', 'references/a.md', expect.any(AbortSignal)),
    );
    const editor = (await within(dialog).findByLabelText('编辑附带文件 references/a.md')) as HTMLTextAreaElement;
    expect(editor.value).toBe('# 文件 A 原文');
    expect(within(dialog).getByText(new RegExp(`总计 ${formatSkillBytes(initialTotal)}`))).toBeVisible();

    // Editing references/a.md replaces its manifest size (100B) with UTF-8 byte length of edited text.
    const editedContent = '中文内容🎉';
    fireEvent.change(editor, { target: { value: editedContent } });
    const afterEditTotal = utf8ByteLength(SAMPLE_SKILL_MD) + utf8ByteLength(editedContent) + 250;
    expect(within(dialog).getByText(new RegExp(`总计 ${formatSkillBytes(afterEditTotal)}`))).toBeVisible();

    // Deleting untouched references/b.md subtracts its manifest size (250B).
    fireEvent.click(within(dialog).getByRole('button', { name: '删除附带文件 references/b.md' }));
    const afterDeleteTotal = utf8ByteLength(SAMPLE_SKILL_MD) + utf8ByteLength(editedContent);
    expect(within(dialog).getByText(new RegExp(`总计 ${formatSkillBytes(afterDeleteTotal)}`))).toBeVisible();

    // Adding a new file adds its UTF-8 byte length.
    fireEvent.change(within(dialog).getByLabelText('新附带文件路径'), { target: { value: 'scripts/run.py' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '添加文件' }));
    const newEditor = within(dialog).getByLabelText('编辑附带文件 scripts/run.py');
    fireEvent.change(newEditor, { target: { value: 'print("你好")' } });
    const afterAddTotal = afterDeleteTotal + utf8ByteLength('print("你好")');
    expect(within(dialog).getByText(new RegExp(`总计 ${formatSkillBytes(afterAddTotal)}`))).toBeVisible();
  });

  it('caches loaded files per dialog, aborts & ignores stale responses on rapid switch, and supports error retry', async () => {
    let resolveA!: (file: AgentSkillFile) => void;
    let resolveB!: (file: AgentSkillFile) => void;
    let signalA: AbortSignal | undefined;
    let failOnce = true;

    const getFile = vi.fn<AgentSkillsApi['getFile']>((_id, path, signal) => {
      if (path === 'references/a.md') {
        if (!signalA) {
          signalA = signal;
          return new Promise<AgentSkillFile>(resolve => {
            resolveA = resolve;
          });
        }
        if (failOnce) {
          failOnce = false;
          return Promise.reject(new BackendApiError(504, 'upstream_timeout', UPSTREAM_TIMEOUT_MESSAGE));
        }
        return Promise.resolve({
          path,
          content: '# 文件 A 重试成功',
          size: 100,
          sha256: 'a'.repeat(64),
        });
      }
      return new Promise<AgentSkillFile>(resolve => {
        resolveB = resolve;
      });
    });

    const api = makeApi({ getFile });
    render(<SkillEditorDialog api={api} skillId="skill-1" onClose={vi.fn()} />);
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByDisplayValue('weekly-report');

    // Open files tab: references/a.md begins loading with status indicator.
    openFilesTab(dialog);
    expect(await within(dialog).findByRole('status')).toHaveTextContent('正在读取文件内容…');
    expect(within(dialog).queryByLabelText('编辑附带文件 references/a.md')).not.toBeInTheDocument();

    // Rapidly switch to references/b.md before a.md resolves: a.md signal must be aborted.
    fireEvent.click(within(dialog).getByRole('button', { name: 'references/b.md' }));
    await waitFor(() => expect(signalA?.aborted).toBe(true));

    // Resolve b.md first, then resolve stale a.md late: b.md must remain intact and a.md must not leak.
    resolveB({ path: 'references/b.md', content: '# 文件 B 正确内容', size: 250, sha256: 'b'.repeat(64) });
    expect(await within(dialog).findByLabelText('编辑附带文件 references/b.md')).toHaveValue('# 文件 B 正确内容');

    resolveA({ path: 'references/a.md', content: '# 过期内容不应覆盖', size: 100, sha256: 'a'.repeat(64) });
    await waitFor(() => {
      expect(within(dialog).getByLabelText('编辑附带文件 references/b.md')).toHaveValue('# 文件 B 正确内容');
    });

    // Switch back to references/a.md -> hits timeout error state with explicit retry button.
    fireEvent.click(within(dialog).getByRole('button', { name: 'references/a.md' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(UPSTREAM_TIMEOUT_MESSAGE);
    const retryButton = within(dialog).getByRole('button', { name: '重试读取' });
    fireEvent.click(retryButton);
    expect(await within(dialog).findByLabelText('编辑附带文件 references/a.md')).toHaveValue('# 文件 A 重试成功');

    // Re-selecting cached b.md and cached a.md must NOT refetch either file.
    const callsBeforeCacheCheck = getFile.mock.calls.length;
    fireEvent.click(within(dialog).getByRole('button', { name: 'references/b.md' }));
    expect(within(dialog).getByLabelText('编辑附带文件 references/b.md')).toHaveValue('# 文件 B 正确内容');
    fireEvent.click(within(dialog).getByRole('button', { name: 'references/a.md' }));
    expect(within(dialog).getByLabelText('编辑附带文件 references/a.md')).toHaveValue('# 文件 A 重试成功');
    expect(getFile.mock.calls.length).toBe(callsBeforeCacheCheck);
  });

  it('omits fileUpserts and fileDeletes on SKILL.md-only save and when edited file is reverted', async () => {
    const api = makeApi();
    const onClose = vi.fn();
    render(<SkillEditorDialog api={api} skillId="skill-1" onClose={onClose} />);
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByDisplayValue('weekly-report');

    // Edit SKILL.md body, open a.md, edit it, then revert it back to original content.
    fireEvent.change(within(dialog).getByLabelText('技能正文（Markdown）'), {
      target: { value: '# 更新后的周报步骤\n' },
    });
    openFilesTab(dialog);
    const editor = await within(dialog).findByLabelText('编辑附带文件 references/a.md');
    fireEvent.change(editor, { target: { value: '# 临时改动' } });
    fireEvent.change(editor, { target: { value: '# 文件 A 原文' } });

    fireEvent.click(within(dialog).getByRole('button', { name: '保存修改' }));
    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
    const [, payload] = (api.update as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(payload).toEqual({
      baseRevision: 4,
      skillMd: expect.stringContaining('# 更新后的周报步骤'),
      enabled: true,
    });
    expect('fileUpserts' in payload).toBe(false);
    expect('fileDeletes' in payload).toBe(false);
    expect('files' in payload).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('submits incremental fileUpserts and fileDeletes and keeps delete-then-readd disjoint', async () => {
    const api = makeApi();
    render(<SkillEditorDialog api={api} skillId="skill-1" onClose={vi.fn()} />);
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByDisplayValue('weekly-report');

    openFilesTab(dialog);
    const editorA = await within(dialog).findByLabelText('编辑附带文件 references/a.md');
    fireEvent.change(editorA, { target: { value: '# 修改后的 A' } });

    // Delete existing b.md, then add and immediately delete a brand-new temp.md.
    fireEvent.click(within(dialog).getByRole('button', { name: '删除附带文件 references/b.md' }));
    fireEvent.change(within(dialog).getByLabelText('新附带文件路径'), { target: { value: 'references/temp.md' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '添加文件' }));
    fireEvent.click(within(dialog).getByRole('button', { name: '删除附带文件 references/temp.md' }));

    // Add a real new file scripts/check.py.
    fireEvent.change(within(dialog).getByLabelText('新附带文件路径'), { target: { value: 'scripts/check.py' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '添加文件' }));
    fireEvent.change(within(dialog).getByLabelText('编辑附带文件 scripts/check.py'), {
      target: { value: 'print(1)' },
    });

    // Re-add previously deleted references/b.md: must move out of fileDeletes into fileUpserts!
    fireEvent.change(within(dialog).getByLabelText('新附带文件路径'), { target: { value: 'references/b.md' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '添加文件' }));
    fireEvent.change(within(dialog).getByLabelText('编辑附带文件 references/b.md'), {
      target: { value: '# 重建 B' },
    });
    expect(api.getFile).toHaveBeenCalledTimes(1); // Never fetched references/b.md!

    fireEvent.click(within(dialog).getByRole('button', { name: '保存修改' }));
    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
    const [, payload] = (api.update as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(payload.fileUpserts).toEqual([
      { path: 'references/a.md', content: '# 修改后的 A' },
      { path: 'scripts/check.py', content: 'print(1)' },
      { path: 'references/b.md', content: '# 重建 B' },
    ]);
    expect('fileDeletes' in payload).toBe(false);
  });

  it('sends fileDeletes when deleting an untouched existing file alongside an upsert', async () => {
    const api = makeApi();
    render(<SkillEditorDialog api={api} skillId="skill-1" onClose={vi.fn()} />);
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByDisplayValue('weekly-report');

    openFilesTab(dialog);
    await within(dialog).findByLabelText('编辑附带文件 references/a.md');
    fireEvent.click(within(dialog).getByRole('button', { name: '删除附带文件 references/b.md' }));
    fireEvent.change(within(dialog).getByLabelText('新附带文件路径'), { target: { value: 'references/new.md' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '添加文件' }));
    fireEvent.change(within(dialog).getByLabelText('编辑附带文件 references/new.md'), {
      target: { value: '# 新增' },
    });

    fireEvent.click(within(dialog).getByRole('button', { name: '保存修改' }));
    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
    const [, payload] = (api.update as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(payload.fileUpserts).toEqual([{ path: 'references/new.md', content: '# 新增' }]);
    expect(payload.fileDeletes).toEqual(['references/b.md']);
  });

  it('displays clear Chinese timeout message on 504/524/upstream_timeout during save and detail load', async () => {
    const onClose = vi.fn();
    const saveApi = makeApi({
      update: vi.fn(async () => {
        throw new BackendApiError(524, 'upstream_timeout', UPSTREAM_TIMEOUT_MESSAGE);
      }),
    });
    render(<SkillEditorDialog api={saveApi} skillId="skill-1" onClose={onClose} />);
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByDisplayValue('weekly-report');

    fireEvent.click(within(dialog).getByRole('button', { name: '保存修改' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(UPSTREAM_TIMEOUT_MESSAGE);
    expect(onClose).not.toHaveBeenCalled();

    cleanup();

    const loadApi = makeApi({
      get: vi.fn(async () => {
        throw new BackendApiError(504, 'upstream_timeout', UPSTREAM_TIMEOUT_MESSAGE);
      }),
    });
    render(<SkillEditorDialog api={loadApi} skillId="skill-1" onClose={vi.fn()} />);
    const loadDialog = await screen.findByRole('dialog');
    expect(await within(loadDialog).findByRole('alert')).toHaveTextContent(UPSTREAM_TIMEOUT_MESSAGE);
  });

  it('lazily loads attached files in read-only mode without rendering editable textarea', async () => {
    const builtinDetail: AgentSkillDetail = {
      ...SAMPLE_DETAIL,
      id: 'builtin:chart-skill',
      name: 'chart-skill',
      builtin: true,
      sourceKind: 'builtin',
      fileCount: 1,
      files: [{ path: 'references/style.md', size: 32, sha256: 'd'.repeat(64) }],
    };
    const api = makeApi({
      get: vi.fn(async () => builtinDetail),
      getFile: vi.fn(async (_id, path) => ({
        path,
        content: '# 只读样式指南',
        size: 32,
        sha256: 'd'.repeat(64),
      })),
    });
    render(<SkillEditorDialog api={api} skillId="builtin:chart-skill" readOnly onClose={vi.fn()} />);
    const dialog = await screen.findByRole('dialog', { name: 'chart-skill' });
    await within(dialog).findByText(/# 周报步骤/);
    expect(api.getFile).not.toHaveBeenCalled();

    openFilesTab(dialog);
    expect(await within(dialog).findByText('# 只读样式指南')).toBeVisible();
    expect(api.getFile).toHaveBeenCalledTimes(1);
    expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument();
  });
});
