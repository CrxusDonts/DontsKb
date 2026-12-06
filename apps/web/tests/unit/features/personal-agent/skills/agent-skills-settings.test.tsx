import { BackendApiError } from '@dontskb/api-client';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  AgentSkillDetail,
  AgentSkillSummary,
  AgentSkillsApi,
} from '../../../../../src/features/personal-agent/skills/agent-skills-api';
import { AgentSkillsSettings } from '../../../../../src/features/personal-agent/skills/agent-skills-settings';

afterEach(() => {
  cleanup();
});

const builtinSkill: AgentSkillSummary = {
  id: 'builtin:knowledge-synthesis',
  name: 'knowledge-synthesis',
  description: '跨文档综述与严格引文提炼',
  builtin: true,
  enabled: true,
  sourceKind: 'builtin',
  sourceRef: null,
  fileCount: 0,
  files: [],
  revision: 1,
  createdAt: null,
  updatedAt: null,
};

const userSkill: AgentSkillSummary = {
  id: 'skill-user-1',
  name: 'weekly-report',
  description: '汇总本周工作产出与风险项',
  builtin: false,
  enabled: true,
  sourceKind: 'manual',
  sourceRef: null,
  fileCount: 1,
  files: [{ path: 'references/template.md', size: 64, sha256: 'a'.repeat(64) }],
  revision: 2,
  createdAt: '2026-11-20T00:00:00Z',
  updatedAt: '2026-11-20T01:00:00Z',
};

function makeApi(overrides: Partial<AgentSkillsApi> = {}): AgentSkillsApi {
  return {
    list: vi.fn(async () => [builtinSkill, userSkill]),
    get: vi.fn(async (id: string): Promise<AgentSkillDetail> => {
      if (id === builtinSkill.id) {
        return {
          ...builtinSkill,
          skillMd: '---\nname: knowledge-synthesis\ndescription: 跨文档综述与严格引文提炼\n---\n\n# 综述步骤\n',
          files: [],
        };
      }
      return {
        ...userSkill,
        skillMd: '---\nname: weekly-report\ndescription: 汇总本周工作产出与风险项\n---\n\n# 周报步骤\n',
        files: [{ path: 'references/template.md', size: 8, sha256: 'a'.repeat(64) }],
      };
    }),
    getFile: vi.fn<AgentSkillsApi['getFile']>(async (_skillId, path) => ({
      path,
      content: '# 模板',
      size: 8,
      sha256: 'a'.repeat(64),
    })),
    create: vi.fn<AgentSkillsApi['create']>(async body => ({
      id: 'skill-new',
      name: 'release-notes',
      description: '编写版本发布说明',
      builtin: false,
      enabled: body.enabled ?? true,
      sourceKind: 'manual' as const,
      sourceRef: null,
      fileCount: body.files?.length ?? 0,
      skillMd: body.skillMd,
      files: (body.files ?? []).map(file => ({ path: file.path, size: file.content.length, sha256: 'b'.repeat(64) })),
      revision: 1,
      createdAt: '2026-11-21T00:00:00Z',
      updatedAt: '2026-11-21T00:00:00Z',
    })),
    update: vi.fn<AgentSkillsApi['update']>(async (_id, body) => {
      const deleted = new Set(body.fileDeletes ?? []);
      const surviving = userSkill.files.filter(file => !deleted.has(file.path));
      const upserted = (body.fileUpserts ?? []).map(file => ({
        path: file.path,
        size: file.content.length,
        sha256: 'c'.repeat(64),
      }));
      const merged = [
        ...surviving.filter(file => !upserted.some(upsert => upsert.path === file.path)),
        ...upserted,
      ];
      return {
        ...userSkill,
        skillMd: body.skillMd,
        files: merged,
        fileCount: merged.length,
        revision: userSkill.revision + 1,
      };
    }),
    setEnabled: vi.fn<AgentSkillsApi['setEnabled']>(async (id, enabled) => ({
      ...(id === builtinSkill.id ? builtinSkill : userSkill),
      enabled,
    })),
    remove: vi.fn<AgentSkillsApi['remove']>(async () => undefined),
    importFile: vi.fn<AgentSkillsApi['importFile']>(async () => ({
      ...userSkill,
      id: 'skill-imported-file',
      name: 'imported-file-skill',
      sourceKind: 'upload_zip' as const,
      skillMd: '---\nname: imported-file-skill\ndescription: 导入技能\n---\n\n正文',
      files: [],
    })),
    inspectUrl: vi.fn<AgentSkillsApi['inspectUrl']>(async url => ({
      sourceType: 'github_repo' as const,
      canonicalUrl: url.startsWith('http') ? url : `https://github.com/${url}`,
      skills: [
        {
          skillPath: 'skills/diagram-design',
          name: 'diagram-design',
          description: 'Create branded architecture and technical diagrams.',
          fileCount: 320,
          totalBytes: 5_857_477,
          skippedFileCount: 0,
          alreadyInstalled: false,
          conflictWithBuiltIn: false,
        },
      ],
    })),
    importUrl: vi.fn<AgentSkillsApi['importUrl']>(async () => ({
      ...userSkill,
      id: 'skill-imported-url',
      name: 'diagram-design',
      sourceKind: 'url' as const,
      skillMd:
        '---\nname: diagram-design\ndescription: Create branded architecture and technical diagrams.\n---\n\n正文',
      files: [],
    })),
    ...overrides,
  };
}

describe('AgentSkillsSettings', () => {
  it('renders builtin and user skill groups, views builtin read-only and toggles enabled state', async () => {
    const api = makeApi();
    render(<AgentSkillsSettings api={api} scope="s1" />);

    expect(await screen.findByText('knowledge-synthesis')).toBeVisible();
    expect(screen.getByText('weekly-report')).toBeVisible();

    const builtinGroup = screen.getByRole('group', { name: '内置技能' });
    expect(within(builtinGroup).getByText('只读')).toBeVisible();
    expect(within(builtinGroup).queryByRole('button', { name: /删除/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '查看 knowledge-synthesis' }));
    const dialog = await screen.findByRole('dialog', { name: 'knowledge-synthesis' });
    expect(await within(dialog).findByText(/# 综述步骤/)).toBeVisible();
    expect(within(dialog).queryByRole('button', { name: '保存修改' })).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getAllByRole('button', { name: '关闭' })[0]!);

    const toggle = screen.getByRole('switch', { name: '启用 knowledge-synthesis' });
    fireEvent.click(toggle);
    await waitFor(() => expect(api.setEnabled).toHaveBeenCalledWith('builtin:knowledge-synthesis', false));
  });

  it('creates a new skill with form/raw mode switch and attached file', async () => {
    const api = makeApi();
    render(<AgentSkillsSettings api={api} scope="s1" />);
    await screen.findByText('weekly-report');

    fireEvent.click(screen.getByRole('button', { name: '新建技能' }));
    const dialog = screen.getByRole('dialog', { name: '新建技能' });

    fireEvent.change(within(dialog).getByLabelText('技能名称'), { target: { value: 'release-notes' } });
    fireEvent.change(within(dialog).getByLabelText('简介'), { target: { value: '编写版本发布说明' } });
    fireEvent.change(within(dialog).getByLabelText('技能正文（Markdown）'), { target: { value: '按变更分类整理。' } });

    // Switch to raw mode and verify frontmatter was composed
    fireEvent.click(within(dialog).getByRole('radio', { name: '原始 SKILL.md' }));
    const rawBox = within(dialog).getByLabelText('完整 SKILL.md（含 YAML frontmatter）') as HTMLTextAreaElement;
    expect(rawBox.value).toContain('name: release-notes');
    expect(rawBox.value).toContain('description: 编写版本发布说明');

    // Switch to files tab and attach a reference file
    fireEvent.mouseDown(within(dialog).getByRole('tab', { name: /附带文件/ }));
    fireEvent.click(within(dialog).getByRole('tab', { name: /附带文件/ }));
    fireEvent.change(within(dialog).getByLabelText('新附带文件路径'), { target: { value: 'references/rules.md' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '添加文件' }));
    fireEvent.change(within(dialog).getByLabelText('编辑附带文件 references/rules.md'), {
      target: { value: '# 规则\n突出破坏性变更。' },
    });

    fireEvent.click(within(dialog).getByRole('button', { name: '创建技能' }));
    await waitFor(() =>
      expect(api.create).toHaveBeenCalledWith({
        skillMd: expect.stringContaining('name: release-notes'),
        files: [{ path: 'references/rules.md', content: '# 规则\n突出破坏性变更。' }],
        enabled: true,
      }),
    );
  });

  it('shows revision conflict recovery when editing a stale user skill', async () => {
    const api = makeApi({
      update: vi.fn(async () => {
        throw new BackendApiError(409, 'revision_conflict', '版本冲突');
      }),
    });
    render(<AgentSkillsSettings api={api} scope="s1" />);
    await screen.findByText('weekly-report');

    fireEvent.click(screen.getByRole('button', { name: '编辑 weekly-report' }));
    const dialog = await screen.findByRole('dialog', { name: /编辑技能 · weekly-report/ });
    await within(dialog).findByDisplayValue('weekly-report');

    fireEvent.click(within(dialog).getByRole('button', { name: '保存修改' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('技能已被其他窗口更新');
    expect(within(dialog).getByRole('button', { name: '载入最新' })).toBeVisible();
  });

  it('inspects and installs a GitHub repo skill, and deletes a user skill after confirmation', async () => {
    const api = makeApi();
    render(<AgentSkillsSettings api={api} scope="s1" />);
    await screen.findByText('weekly-report');

    fireEvent.click(screen.getByRole('button', { name: '导入技能' }));
    const importDialog = screen.getByRole('dialog', { name: '导入技能' });
    fireEvent.change(within(importDialog).getByLabelText('GitHub 仓库或公开链接'), {
      target: { value: 'cathrynlavery/diagram-design' },
    });
    fireEvent.click(within(importDialog).getByRole('button', { name: '解析' }));

    expect(await within(importDialog).findByText('diagram-design')).toBeVisible();
    expect(within(importDialog).getByText('320 个附带文件')).toBeVisible();
    expect(within(importDialog).getByText('5.6 MiB')).toBeVisible();

    // 单技能仓库自动勾选，点击安装技能直接按 skillPath 导入
    fireEvent.click(within(importDialog).getByRole('button', { name: '安装技能' }));
    await waitFor(() =>
      expect(api.importUrl).toHaveBeenCalledWith(
        'https://github.com/cathrynlavery/diagram-design',
        'skills/diagram-design',
        expect.any(AbortSignal),
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: '删除 weekly-report' }));
    const deleteDialog = screen.getByRole('dialog', { name: '删除技能「weekly-report」？' });
    fireEvent.click(within(deleteDialog).getByRole('button', { name: '确认删除' }));
    await waitFor(() => expect(api.remove).toHaveBeenCalledWith('skill-user-1'));
    await waitFor(() => expect(screen.queryByText('weekly-report')).not.toBeInTheDocument());
  });

  it('supports selecting and batch installing multiple skills from a multi-skill GitHub repo', async () => {
    const api = makeApi({
      inspectUrl: vi.fn<AgentSkillsApi['inspectUrl']>(async () => ({
        sourceType: 'github_repo' as const,
        canonicalUrl: 'https://github.com/acme/agent-skills',
        skills: [
          {
            skillPath: 'skills/alpha',
            name: 'alpha-skill',
            description: 'Alpha skill',
            fileCount: 3,
            totalBytes: 4096,
            skippedFileCount: 1,
            alreadyInstalled: false,
            conflictWithBuiltIn: false,
          },
          {
            skillPath: 'skills/beta',
            name: 'beta-skill',
            description: 'Beta skill',
            fileCount: 0,
            totalBytes: 1024,
            skippedFileCount: 0,
            alreadyInstalled: false,
            conflictWithBuiltIn: false,
          },
          {
            skillPath: 'skills/weekly-report',
            name: 'weekly-report',
            description: 'Already installed',
            fileCount: 1,
            totalBytes: 1024,
            skippedFileCount: 0,
            alreadyInstalled: true,
            conflictWithBuiltIn: false,
          },
        ],
      })),
    });
    render(<AgentSkillsSettings api={api} scope="s1" />);
    await screen.findByText('weekly-report');

    fireEvent.click(screen.getByRole('button', { name: '导入技能' }));
    const dialog = screen.getByRole('dialog', { name: '导入技能' });
    fireEvent.change(within(dialog).getByLabelText('GitHub 仓库或公开链接'), {
      target: { value: 'https://github.com/acme/agent-skills' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: '解析技能' }));

    expect(await within(dialog).findByText('发现 3 个技能')).toBeVisible();
    expect(within(dialog).getByText('已忽略 1 个非文本文件')).toBeVisible();
    expect(within(dialog).getByRole('checkbox', { name: '选择技能 weekly-report' })).toBeDisabled();

    fireEvent.click(within(dialog).getByRole('button', { name: '全选可安装' }));
    fireEvent.click(within(dialog).getByRole('button', { name: '安装已选 (2)' }));

    await waitFor(() => {
      expect(api.importUrl).toHaveBeenCalledWith(
        'https://github.com/acme/agent-skills',
        'skills/alpha',
        expect.any(AbortSignal),
      );
      expect(api.importUrl).toHaveBeenCalledWith(
        'https://github.com/acme/agent-skills',
        'skills/beta',
        expect.any(AbortSignal),
      );
    });
  });

  it('renders unified skill header without duplicate card and aborts URL inspection on unmount', async () => {
    let seenSignal: AbortSignal | undefined;
    const api = makeApi({
      list: vi.fn(async () => [builtinSkill]),
      inspectUrl: vi.fn<AgentSkillsApi['inspectUrl']>(
        (_url, signal) =>
          new Promise(() => {
            seenSignal = signal;
          }),
      ),
    });
    const view = render(<AgentSkillsSettings api={api} scope="s1" />);
    await screen.findByText('knowledge-synthesis');
    expect(screen.queryByText('Agent 技能')).not.toBeInTheDocument();
    const myGroup = screen.getByRole('group', { name: '我的技能' });
    expect(within(myGroup).getByText('还没有自定义技能')).toBeVisible();
    expect(within(myGroup).queryByRole('button')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '导入技能' }));
    const dialog = screen.getByRole('dialog', { name: '导入技能' });
    fireEvent.change(within(dialog).getByLabelText('GitHub 仓库或公开链接'), {
      target: { value: 'https://github.com/acme/repo' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: '解析技能' }));
    await waitFor(() => expect(seenSignal).toBeDefined());
    expect(seenSignal?.aborted).toBe(false);
    view.unmount();
    expect(seenSignal?.aborted).toBe(true);
  });

  it('surfaces Chinese upstream_timeout guidance when skill import times out with 504/524', async () => {
    const api = makeApi({
      importUrl: vi.fn<AgentSkillsApi['importUrl']>(async () => {
        throw new BackendApiError(524, 'upstream_timeout', '服务器响应超时，请稍后刷新确认结果后重试');
      }),
    });
    render(<AgentSkillsSettings api={api} scope="s1" />);
    await screen.findByText('weekly-report');

    fireEvent.click(screen.getByRole('button', { name: '导入技能' }));
    const dialog = screen.getByRole('dialog', { name: '导入技能' });
    fireEvent.change(within(dialog).getByLabelText('GitHub 仓库或公开链接'), {
      target: { value: 'cathrynlavery/diagram-design' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: '解析' }));
    await within(dialog).findByText('diagram-design');

    fireEvent.click(within(dialog).getByRole('button', { name: '安装技能' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('服务器响应超时，请稍后刷新确认结果后重试');
  });
});
