import { BackendApiError } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@dontskb/ui/kit/dialog';
import { Input } from '@dontskb/ui/kit/input';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { useEffect, useState } from 'react';
import { definitelyRejected } from '../runtime/operation-outcome';
import type { CodeArtifact, CodeArtifactApi, CodeSkill, CodeSkillCommand } from './code-artifact-api';

export function CodeSkillPublisher({
  artifact,
  api,
  scope,
  close,
}: {
  artifact: CodeArtifact;
  api: CodeArtifactApi;
  scope: string;
  close: () => void;
}) {
  const key = JSON.stringify(['dontskb:code-skill-publish:v1', scope, artifact.artifactId, artifact.version]);
  const [pending, setPending] = useState<CodeSkillCommand | null>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? 'null') as CodeSkillCommand | null;
    } catch {
      return null;
    }
  });
  const [name, setName] = useState(pending?.name ?? `code-${artifact.artifactId.slice(0, 8)}-v${artifact.version}`);
  const [description, setDescription] = useState(pending?.description ?? artifact.title);
  const [parameters, setParameters] = useState(pending?.parameters ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [reviewed, setReviewed] = useState<{ name: string; skill: CodeSkill | null } | null>(null);
  const [lookupError, setLookupError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (pending || saved || conflict) return;
    setReviewed(null);
    setLookupError('');
    if (!/^[a-z][a-z0-9-]{0,62}$/.test(name)) return;
    const controller = new AbortController();
    void api.namedSkill(name, controller.signal).then(
      skill => {
        if (!controller.signal.aborted) setReviewed({ name, skill });
      },
      () => {
        if (!controller.signal.aborted) setLookupError('无法核对技能版本，请重试后再发布。');
      },
    );
    return () => controller.abort();
  }, [api, name, pending, saved, conflict, reload]);
  const checked = !conflict && reviewed?.name === name;
  async function publish() {
    if (busy || saved || (!pending && !checked)) return;
    const command = pending ?? {
      operationId: crypto.randomUUID(),
      baseRevision: reviewed?.skill?.revision ?? 0,
      artifact: { artifactId: artifact.artifactId, version: artifact.version },
      name,
      description,
      entrypoint: artifact.entrypoint,
      parameters,
    };
    try {
      localStorage.setItem(key, JSON.stringify(command));
    } catch {
      setError('操作尚未保存到本机，请重试。');
      return;
    }
    setPending(command);
    setBusy(true);
    setError('');
    try {
      await api.publishSkill(command);
      localStorage.removeItem(key);
      setSaved(true);
    } catch (failure) {
      if (definitelyRejected(failure)) {
        localStorage.removeItem(key);
        setPending(null);
        if (failure instanceof BackendApiError && failure.status === 409) {
          setConflict(true);
          setReviewed(null);
          setError('技能版本已变化。请重新核对技能版本，检查后再确认发布。');
        } else setError('发布被拒绝。请检查输入与作品版本后重试。');
      } else setError('发布结果尚未确认。重试会核实同一操作，不会重复发布。');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) close();
      }}
    >
      <DialogContent size="lg" className="max-h-[85dvh] overflow-y-auto">
        <DialogTitle>发布为个人代码技能</DialogTitle>
        <DialogDescription>
          将《{artifact.title}》固定版本 v{artifact.version}加入个人技能。仅明确开启代码沙箱的任务可使用，不会自动运行。
        </DialogDescription>
        {saved ? (
          <div role="status" className="space-y-3">
            <p>发布操作已确认。可在 Agent 设置中查看和撤销技能。</p>
            <Button onClick={close}>完成</Button>
          </div>
        ) : (
          <form
            className="space-y-3"
            onSubmit={e => {
              e.preventDefault();
              void publish();
            }}
          >
            <label className="block space-y-1 text-sm">
              技能名称
              <Input
                aria-label="技能名称"
                value={name}
                pattern="[a-z][a-z0-9-]{0,62}"
                maxLength={63}
                required
                readOnly={!!pending || busy}
                onChange={e => {
                  setName(e.target.value);
                  setConflict(false);
                  setError('');
                }}
              />
              <span className="text-xs text-kb-fg-muted">小写字母开头，使用字母、数字和短横线。</span>
            </label>
            <label className="block space-y-1 text-sm">
              用途说明
              <Textarea
                aria-label="用途说明"
                value={description}
                maxLength={1000}
                required
                readOnly={!!pending || busy}
                onChange={e => setDescription(e.target.value)}
              />
            </label>
            <label className="block space-y-1 text-sm">
              输入与参数约定
              <Textarea
                aria-label="输入与参数约定"
                value={parameters}
                maxLength={2000}
                readOnly={!!pending || busy}
                onChange={e => setParameters(e.target.value)}
              />
            </label>
            <p className="break-all text-xs text-kb-fg-muted">
              入口：{artifact.entrypoint} · 技能源文件只读，撤销后会停止使用它的运行沙箱。
            </p>
            {!pending && checked && reviewed?.skill && (
              <p role="status" className="text-sm text-kb-fg-muted">
                {reviewed.skill.status === 'revoked' ? '将重新启用已撤销技能' : '将更新已有技能'}「{name}」， 当前第{' '}
                {reviewed.skill.revision} 版；确认后绑定本作品 v{artifact.version}。
              </p>
            )}
            {lookupError && (
              <p role="alert" className="text-sm text-kb-danger">
                {lookupError}
              </p>
            )}
            {!pending && (lookupError || conflict) && (
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setConflict(false);
                  setError('');
                  setReload(value => value + 1);
                }}
              >
                重新核对技能版本
              </Button>
            )}
            {error && (
              <p role="alert" className="text-sm text-kb-danger">
                {error}
              </p>
            )}
            <Button type="submit" disabled={busy || !name || !description.trim() || (!pending && !checked)}>
              {busy ? '正在发布…' : pending ? '核实并重试' : '确认发布技能'}
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
