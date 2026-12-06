import { BackendApiError, UPSTREAM_TIMEOUT_MESSAGE } from '@dontskb/api-client';
import type { AgentSkillFileInput, AgentSkillFileSummary } from './agent-skills-api';
import { utf8ByteLength } from './skill-frontmatter';

export interface SkillVisibleFile {
  path: string;
  size: number;
  isNew: boolean;
  isDirty: boolean;
}

export interface SkillFilesDraftState {
  manifestFiles: readonly AgentSkillFileSummary[];
  loadedContents: Readonly<Record<string, string>>;
  dirtyFiles: Readonly<Record<string, string>>;
  deletedPaths: readonly string[];
}

function hasOwn(record: Readonly<Record<string, string>>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

export function createInitialFilesDraft(
  manifestFiles: readonly AgentSkillFileSummary[] = [],
): SkillFilesDraftState {
  return {
    manifestFiles,
    loadedContents: {},
    dirtyFiles: {},
    deletedPaths: [],
  };
}

export function cacheLoadedSkillFile(
  state: SkillFilesDraftState,
  path: string,
  content: string,
): SkillFilesDraftState {
  if (hasOwn(state.loadedContents, path) && state.loadedContents[path] === content) {
    return state;
  }
  return {
    ...state,
    loadedContents: {
      ...state.loadedContents,
      [path]: content,
    },
  };
}

export function addSkillDraftFile(state: SkillFilesDraftState, path: string): SkillFilesDraftState {
  return {
    ...state,
    deletedPaths: state.deletedPaths.filter(item => item !== path),
    dirtyFiles: {
      ...state.dirtyFiles,
      [path]: '',
    },
  };
}

export function updateSkillDraftFileContent(
  state: SkillFilesDraftState,
  path: string,
  content: string,
): SkillFilesDraftState {
  const isExistingManifest =
    state.manifestFiles.some(item => item.path === path) && !state.deletedPaths.includes(path);
  if (isExistingManifest && hasOwn(state.loadedContents, path) && state.loadedContents[path] === content) {
    if (!hasOwn(state.dirtyFiles, path)) return state;
    const nextDirty = { ...state.dirtyFiles };
    delete nextDirty[path];
    return {
      ...state,
      dirtyFiles: nextDirty,
    };
  }
  return {
    ...state,
    dirtyFiles: {
      ...state.dirtyFiles,
      [path]: content,
    },
  };
}

export function removeSkillDraftFile(state: SkillFilesDraftState, path: string): SkillFilesDraftState {
  const isManifest = state.manifestFiles.some(item => item.path === path);
  const nextDirty = { ...state.dirtyFiles };
  delete nextDirty[path];
  if (!isManifest) {
    return {
      ...state,
      dirtyFiles: nextDirty,
    };
  }
  const nextDeleted = state.deletedPaths.includes(path)
    ? state.deletedPaths
    : [...state.deletedPaths, path];
  return {
    ...state,
    dirtyFiles: nextDirty,
    deletedPaths: nextDeleted,
  };
}

export function getVisibleSkillFiles(state: SkillFilesDraftState): SkillVisibleFile[] {
  const deletedSet = new Set(state.deletedPaths);
  const manifestPathSet = new Set(state.manifestFiles.map(item => item.path));

  const surviving: SkillVisibleFile[] = state.manifestFiles
    .filter(item => !deletedSet.has(item.path))
    .map(item => {
      const isDirty = hasOwn(state.dirtyFiles, item.path);
      return {
        path: item.path,
        size: isDirty ? utf8ByteLength(state.dirtyFiles[item.path]!) : item.size,
        isNew: false,
        isDirty,
      };
    });

  const added: SkillVisibleFile[] = Object.keys(state.dirtyFiles)
    .filter(path => !manifestPathSet.has(path))
    .map(path => ({
      path,
      size: utf8ByteLength(state.dirtyFiles[path]!),
      isNew: true,
      isDirty: true,
    }));

  return [...surviving, ...added];
}

export function computeSkillFilesBytes(state: SkillFilesDraftState): number {
  return getVisibleSkillFiles(state).reduce((sum, file) => sum + file.size, 0);
}

export function getSkillFileDraftContent(state: SkillFilesDraftState, path: string | null): string | null {
  if (path === null) return null;
  if (hasOwn(state.dirtyFiles, path)) return state.dirtyFiles[path]!;
  if (hasOwn(state.loadedContents, path)) return state.loadedContents[path]!;
  return null;
}

export function needsLazySkillFileFetch(state: SkillFilesDraftState, path: string | null): boolean {
  if (path === null) return false;
  if (hasOwn(state.dirtyFiles, path) || hasOwn(state.loadedContents, path)) return false;
  if (state.deletedPaths.includes(path)) return false;
  return state.manifestFiles.some(item => item.path === path);
}

export function buildSkillFilePatch(state: SkillFilesDraftState): {
  fileUpserts?: AgentSkillFileInput[];
  fileDeletes?: string[];
} {
  const upsertEntries = Object.entries(state.dirtyFiles);
  const upsertPaths = new Set(upsertEntries.map(([path]) => path));
  const deletes = state.deletedPaths.filter(path => !upsertPaths.has(path));
  return {
    ...(upsertEntries.length > 0
      ? { fileUpserts: upsertEntries.map(([path, content]) => ({ path, content })) }
      : {}),
    ...(deletes.length > 0 ? { fileDeletes: deletes } : {}),
  };
}

export function buildCreateSkillFiles(state: SkillFilesDraftState): AgentSkillFileInput[] {
  return getVisibleSkillFiles(state).map(file => ({
    path: file.path,
    content: state.dirtyFiles[file.path] ?? '',
  }));
}

export function isUpstreamTimeoutError(failure: unknown): boolean {
  return (
    failure instanceof BackendApiError &&
    (failure.code === 'upstream_timeout' || failure.status === 504 || failure.status === 524)
  );
}

export function mapSkillSaveError(failure: unknown): { message: string; conflict: boolean } {
  if (isUpstreamTimeoutError(failure)) {
    return { message: UPSTREAM_TIMEOUT_MESSAGE, conflict: false };
  }
  if (failure instanceof BackendApiError) {
    if (failure.code === 'revision_conflict') {
      return { message: '技能已被其他窗口更新，请重新载入最新版本后再保存。', conflict: true };
    }
    if (failure.code === 'operation_conflict') {
      return { message: '已存在同名技能或与内置技能重名，请更换名称。', conflict: false };
    }
    if (failure.status === 413 || failure.code === 'payload_too_large') {
      return { message: '技能内容或附带文件超过体积上限，请精简后再试。', conflict: false };
    }
    if (failure.desc) return { message: failure.desc, conflict: false };
  }
  return { message: '保存失败，请检查内容后重试。', conflict: false };
}

export function mapSkillDetailLoadError(failure: unknown): string {
  if (isUpstreamTimeoutError(failure)) {
    return UPSTREAM_TIMEOUT_MESSAGE;
  }
  if (failure instanceof BackendApiError && failure.code !== 'not_found' && failure.desc) {
    return failure.desc;
  }
  return '未能读取技能详情，请重试。';
}

export function mapSkillFileLoadError(failure: unknown): string {
  if (isUpstreamTimeoutError(failure)) {
    return UPSTREAM_TIMEOUT_MESSAGE;
  }
  if (failure instanceof BackendApiError) {
    if (failure.code === 'not_found') {
      return '未找到该附带文件，请重新载入技能后重试。';
    }
    if (failure.desc) return failure.desc;
  }
  return '未能读取附带文件内容，请重试。';
}
