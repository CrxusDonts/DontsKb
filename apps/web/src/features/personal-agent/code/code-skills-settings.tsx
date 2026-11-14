import { Button } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@dontskb/ui/kit/dialog';
import { useEffect, useState } from 'react';
import { definitelyRejected } from '../runtime/operation-outcome';
import type { CodeArtifactApi, CodeSkill } from './code-artifact-api';
export function CodeSkillsSettings({ api, scope }: { api: CodeArtifactApi; scope: string }) {
  const [items, setItems] = useState<CodeSkill[]>([]),
    [refresh, setRefresh] = useState(0),
    [loading, setLoading] = useState(true),
    [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<CodeSkill | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    const request = new AbortController();
    setLoading(true);
    setFailed(false);
    void api
      .skills(request.signal)
      .then(values => {
        if (!request.signal.aborted) setItems(values);
      })
      .catch(() => {
        if (!request.signal.aborted) setFailed(true);
      })
      .finally(() => {
        if (!request.signal.aborted) setLoading(false);
      });
    return () => request.abort();
  }, [api, refresh]);
  async function revoke() {
    if (!selected || busy) return;
    setBusy(true);
    setError('');
    const key = JSON.stringify(['dontskb:code-skill-revoke:v1', scope, selected.id, selected.revision]);
    try {
      const operation = localStorage.getItem(key) ?? crypto.randomUUID();
      localStorage.setItem(key, operation);
      await api.revokeSkill(selected, operation);
      localStorage.removeItem(key);
      setSelected(null);
      setRefresh(v => v + 1);
    } catch (failure) {
      if (definitelyRejected(failure)) {
        localStorage.removeItem(key);
        setError('技能已变化，请刷新后重新选择。');
        setRefresh(v => v + 1);
      } else setError('撤销结果尚未确认，请重试核实原操作。');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="个人代码技能" className="mt-8 space-y-3 border-t border-kb-line pt-5 text-sm">
      <div className="flex items-center justify-between gap-2">
        <h2 className="m-0 text-sm font-medium">个人代码技能</h2>
        <Button variant="ghost" size="sm" disabled={loading} onClick={() => setRefresh(v => v + 1)}>
          刷新技能
        </Button>
      </div>
      <p className="text-xs text-kb-fg-muted">从代码作品卡片显式发布。每项绑定固定版本，普通问答不会执行这些代码。</p>
      {loading && (
        <p role="status" className="text-kb-fg-muted">
          正在加载技能…
        </p>
      )}
      {failed && (
        <p role="alert" className="text-kb-danger">
          未能读取技能，请刷新重试。
        </p>
      )}
      {!loading && !failed && !items.length && (
        <p className="rounded-kb-control bg-kb-subtle p-3 text-kb-fg-muted">
          还没有发布个人代码技能。完成代码任务后，可从作品卡片发布。
        </p>
      )}
      <ul className="m-0 list-none divide-y divide-kb-line p-0">
        {items.map(skill => (
          <li key={skill.id} className="flex gap-3 py-3">
            <div className="min-w-0 flex-1">
              <p className="m-0 break-words font-medium">{skill.name}</p>
              <p className="my-1 break-words text-xs text-kb-fg-muted">{skill.description}</p>
              <p className="m-0 break-all text-xs text-kb-fg-faint">
                固定版本 v{skill.artifact.version} · {skill.entrypoint}
              </p>
            </div>
            <Button
              size="sm"
              variant="ghost"
              aria-label={`撤销 ${skill.name}`}
              onClick={() => {
                setError('');
                setSelected(skill);
              }}
            >
              撤销
            </Button>
          </li>
        ))}
      </ul>
      {selected && (
        <Dialog
          open
          onOpenChange={open => {
            if (!open) setSelected(null);
          }}
        >
          <DialogContent>
            <DialogTitle>撤销个人代码技能</DialogTitle>
            <DialogDescription>
              撤销 {selected.name} 后，使用它的运行沙箱会停止。已经保存的源码与作品版本仍然保留。
            </DialogDescription>
            {error && (
              <p role="alert" className="text-sm text-kb-danger">
                {error}
              </p>
            )}
            <Button disabled={busy} onClick={() => void revoke()}>
              {busy ? '正在撤销…' : '确认撤销技能'}
            </Button>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}
