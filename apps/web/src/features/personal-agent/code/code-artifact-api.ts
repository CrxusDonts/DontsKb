import { type BackendComponents, backendData, type createBackendClient } from '@dontskb/api-client';
import { assetAccess } from '../../assets/asset-access';

export type CodeArtifact = BackendComponents['schemas']['AgentCodeArtifact'];
export type CodeArtifactRef = BackendComponents['schemas']['AgentCodeArtifactRef'];
export type ExecutionInputs = BackendComponents['schemas']['AgentExecutionInputs'];
export type SandboxCapabilities = BackendComponents['schemas']['AgentSandboxCapabilities'];
export type CodeSkill = BackendComponents['schemas']['AgentCodeSkill'];
export type CodeSkillCommand = BackendComponents['schemas']['AgentCodeSkillCommand'];
type Asset = BackendComponents['schemas']['Asset'];

export function createCodeArtifactApi(client: ReturnType<typeof createBackendClient>) {
  return {
    async skills(signal?: AbortSignal) {
      return backendData(await client.GET('/api/v1/agent/code-skills', { signal: signal ?? null }));
    },
    async namedSkill(name: string, signal?: AbortSignal) {
      const rows = backendData(
        await client.GET('/api/v1/agent/code-skills', {
          params: { query: { name } },
          signal: signal ?? null,
        }),
      );
      return rows[0] ?? null;
    },
    async publishSkill(command: CodeSkillCommand) {
      return backendData(
        await client.POST('/api/v1/agent/code-artifacts/{id}/versions/{version}/skill', {
          params: { path: { id: command.artifact.artifactId, version: command.artifact.version } },
          body: command,
        }),
      );
    },
    async revokeSkill(skill: Pick<CodeSkill, 'id' | 'revision'>, operationId: string) {
      return backendData(
        await client.POST('/api/v1/agent/code-skills/{id}/revoke', {
          params: { path: { id: skill.id } },
          body: { operationId, baseRevision: skill.revision },
        }),
      );
    },
    async capabilities(signal?: AbortSignal) {
      return backendData(await client.GET('/api/v1/agent/sandbox/capabilities', { signal: signal ?? null }));
    },
    async list(q = '', cursor?: string, signal?: AbortSignal) {
      return backendData(
        await client.GET('/api/v1/agent/code-artifacts', {
          params: { query: { q, limit: 20, ...(cursor ? { cursor } : {}) } },
          signal: signal ?? null,
        }),
      );
    },
    async get(ref: CodeArtifactRef, signal?: AbortSignal) {
      return backendData(
        await client.GET('/api/v1/agent/code-artifacts/{id}/versions/{version}', {
          params: { path: { id: ref.artifactId, version: ref.version } },
          signal: signal ?? null,
        }),
      );
    },
    async versions(id: string, cursor?: string, signal?: AbortSignal) {
      return backendData(
        await client.GET('/api/v1/agent/code-artifacts/{id}/versions', {
          params: { path: { id }, query: { limit: 20, ...(cursor ? { cursor } : {}) } },
          signal: signal ?? null,
        }),
      );
    },
    async readFile(file: Asset, signal?: AbortSignal): Promise<Uint8Array> {
      const scoped = assetAccess.scope(signal);
      const blob = await assetAccess.load(file.id, scoped);
      if (blob.size !== file.size || blob.size > 6291456) throw new Error('文件大小与保存记录不一致。');
      const buffer = await blob.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', buffer);
      const hash = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('');
      if (hash !== file.sha256) throw new Error('文件校验失败，请重新加载。');
      scoped.throwIfAborted();
      return new Uint8Array(buffer);
    },
  };
}
export type CodeArtifactApi = ReturnType<typeof createCodeArtifactApi>;
