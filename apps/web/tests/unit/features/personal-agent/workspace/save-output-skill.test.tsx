import { TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  canSaveOutputSkill,
  SaveOutputSkill,
} from '../../../../../src/features/personal-agent/workspace/save-output-skill';
import type { WorkspaceOutputItem } from '../../../../../src/features/personal-agent/workspace/workspace-types';

const mocked = vi.hoisted(() => ({ importFile: vi.fn(), loadVerifiedAssetBytes: vi.fn() }));
vi.mock('../../../../../src/app/providers', () => ({ useBackendClient: () => ({}) }));
vi.mock('../../../../../src/features/assets/asset-access', () => ({
  assetAccess: { scope: (signal: AbortSignal) => signal },
}));
vi.mock('../../../../../src/features/personal-agent/skills/agent-skills-api', () => ({
  agentSkillsQueryKey: [],
  createAgentSkillsApi: () => ({ importFile: mocked.importFile }),
}));
vi.mock('../../../../../src/features/personal-agent/workspace/previewers/file-loader', () => ({
  decodeUtf8Text: (bytes: Uint8Array) => new TextDecoder().decode(bytes),
  loadVerifiedAssetBytes: mocked.loadVerifiedAssetBytes,
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const text = '---\nname: weekly-review\ndescription: 周报复核\n---\n\n核对每项风险。';
const bytes = new TextEncoder().encode(text);
const output: WorkspaceOutputItem = {
  id: 'out-v2',
  taskId: 'task',
  assetId: 'asset-v2',
  relativePath: 'outputs/SKILL.md',
  workspacePath: '/home/user/workspace/outputs/SKILL.md',
  fileName: 'SKILL.md',
  size: bytes.length,
  sha256: '2'.repeat(64),
  version: 2,
  role: 'output',
  contentType: 'text/markdown',
};

it('previews the exact version and imports its bytes only after confirmation', async () => {
  mocked.loadVerifiedAssetBytes.mockResolvedValue(bytes);
  mocked.importFile.mockResolvedValue({});
  const onSaved = vi.fn();
  render(
    <TooltipProvider>
      <SaveOutputSkill output={output} onSaved={onSaved} />
    </TooltipProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: '保存为技能' }));
  expect(await screen.findByText('weekly-review')).toBeTruthy();
  expect(screen.getByText('SKILL.md · v2')).toBeTruthy();
  expect(mocked.loadVerifiedAssetBytes).toHaveBeenCalledWith(output, expect.any(AbortSignal));
  expect(mocked.importFile).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '确认保存' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  const [file] = mocked.importFile.mock.calls[0] ?? [];
  expect(file.name).toBe('SKILL.md');
  const originalText = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsText(file);
  });
  expect(originalText).toBe(text);
});

it('only offers the action for an exact SKILL.md with verified asset metadata', () => {
  expect(canSaveOutputSkill(output)).toBe(true);
  expect(canSaveOutputSkill({ ...output, fileName: 'skill.md' })).toBe(false);
  expect(canSaveOutputSkill({ ...output, sha256: '' })).toBe(false);
});
