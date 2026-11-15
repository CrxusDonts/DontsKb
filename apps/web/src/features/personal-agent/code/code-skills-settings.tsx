import { Button } from '@dontskb/ui/kit/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@dontskb/ui/kit/dialog';
import { useEffect, useRef, useState } from 'react';
import { SettingsGroup, SettingsRow } from '../../settings/settings-layout';
import { definitelyRejected } from '../runtime/operation-outcome';
import { SettingsListSkeleton } from '../settings/settings-list-skeleton';
import type { CodeArtifact, CodeArtifactApi, CodeSkill } from './code-artifact-api';
import { CodeArtifactPicker } from './code-artifact-picker';
import { CodeSkillPublisher } from './code-skill-publisher';
import { CodeSourceViewer } from './code-source-viewer';
export function CodeSkillsSettings({ api, scope }: { api: CodeArtifactApi; scope: string }) {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [items, setItems] = useState<CodeSkill[]>([]),
    [refresh, setRefresh] = useState(0),
    [loading, setLoading] = useState(true),
    [failed, setFailed] = useState(false);
  const [source, setSource] = useState<CodeArtifact | null>(null);
  const [sourceRef, setSourceRef] = useState<CodeSkill['artifact'] | null>(null);
  const [picker, setPicker] = useState(false);
  const [artifact, setArtifact] = useState<CodeArtifact | null>(null);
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
  useEffect(() => {
    if (!sourceRef) return;
    const request = new AbortController();
    void api.get(sourceRef, request.signal).then(
      value => {
        if (!request.signal.aborted) {
          setSource(value);
        }
      },
      () => {
        if (!request.signal.aborted) setError('来源作品读取失败，请重试。');
      },
    );
    return () => request.abort();
  }, [api, sourceRef]);
  const intentKey = JSON.stringify(['dontskb:code-skill-revoke-intent:v2', scope]);
  type RevokeIntent = { id: string; revision: number; operationId: string; name: string };
  const [intent, setIntent] = useState<RevokeIntent | null>(() => {
    try {
      const saved = localStorage.getItem(intentKey);
      if (saved) return JSON.parse(saved) as RevokeIntent;
    } catch {
      /* storage unavailable */
    }
    return null;
  });
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  function clearIntent(current: RevokeIntent) {
    const saved = localStorage.getItem(intentKey);
    if (saved && (JSON.parse(saved) as RevokeIntent).operationId === current.operationId)
      localStorage.removeItem(intentKey);
  }
  async function revoke(original?: RevokeIntent) {
    if (busy || (!selected && !original)) return;
    const current = original ??
      intent ?? {
        id: selected!.id,
        revision: selected!.revision,
        name: selected!.name,
        operationId: crypto.randomUUID(),
      };
    if (intent && current.operationId !== intent.operationId) return;
    try {
      localStorage.setItem(intentKey, JSON.stringify(current));
    } catch {
      setError('无法保存撤销操作，请重试。');
      return;
    }
    setIntent(current);
    setBusy(true);
    setError('');
    try {
      await api.revokeSkill(
        selected?.id === current.id && selected.revision === current.revision ? selected : current,
        current.operationId,
      );
      clearIntent(current);
      if (!mounted.current) return;
      setIntent(null);
      setSelected(null);
      setRefresh(v => v + 1);
    } catch (failure) {
      if (definitelyRejected(failure)) {
        clearIntent(current);
        if (!mounted.current) return;
        setIntent(null);
        setError('技能已变化，请刷新后重新选择。');
        setRefresh(v => v + 1);
      } else if (mounted.current) setError('撤销结果尚未确认，请重试核实原操作。');
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  return (
    <section aria-label="可复用技能" className="min-w-0">
      <SettingsGroup title="可复用技能">
        <SettingsRow label="可复用技能" description="把常用的画图、分析脚本保存下来，之后继续使用。" />
        {intent && (
          <SettingsRow
            label={`${intent.name} 的撤销结果尚未确认`}
            control={
              <Button size="sm" disabled={busy} onClick={() => void revoke(intent)}>
                核实 {intent.name} 撤销结果
              </Button>
            }
          />
        )}
        {loading && !items.length && <SettingsListSkeleton label="正在读取技能" />}
        {failed && (
          <SettingsRow
            label="未能读取技能"
            control={
              <Button size="sm" onClick={() => setRefresh(v => v + 1)}>
                重试
              </Button>
            }
          />
        )}
        {!loading && !failed && !items.length && (
          <SettingsRow
            label="把完成的代码作品保存为技能，便于重复使用"
            control={
              <Button size="sm" onClick={() => setPicker(true)}>
                查看代码作品
              </Button>
            }
          />
        )}
        {items.map(skill => (
          <SettingsRow
            key={skill.id}
            label={skill.name}
            description={`${skill.description} · ${skill.status === 'active' ? '可使用' : '已撤销'}`}
            control={
              <Button
                size="sm"
                variant="ghost"
                disabled={!!intent && intent.id !== skill.id}
                aria-label={`查看 ${skill.name} 详情`}
                onClick={() => {
                  const pending = intent?.id === skill.id && intent.revision === skill.revision;
                  setConfirmRevoke(pending);
                  setError(pending ? '撤销结果尚未确认，请核实原操作。' : '');
                  setSelected(skill);
                }}
              >
                详情
              </Button>
            }
          />
        ))}
      </SettingsGroup>
      {picker && (
        <CodeArtifactPicker
          api={api}
          allowCreate={false}
          onNew={() => {}}
          onClose={() => setPicker(false)}
          onSelect={value => {
            setPicker(false);
            setArtifact(value);
          }}
        />
      )}
      {artifact && (
        <CodeSkillPublisher
          artifact={artifact}
          api={api}
          scope={scope}
          close={() => {
            setArtifact(null);
            setRefresh(v => v + 1);
          }}
        />
      )}
      {source && (
        <CodeSourceViewer
          artifact={source}
          api={api}
          close={() => {
            setSource(null);
            setSourceRef(null);
          }}
        />
      )}
      {selected && !source && (
        <Dialog
          open
          onOpenChange={open => {
            if (!open && !busy) {
              setSourceRef(null);
              setSelected(null);
            }
          }}
        >
          <DialogContent aria-describedby={undefined}>
            <DialogTitle>{selected.name}</DialogTitle>
            <p>
              固定版本 v{selected.artifact.version} · 入口：{selected.entrypoint}
            </p>
            <Button
              variant="secondary"
              onClick={() => {
                setError('');
                setSourceRef({ ...selected.artifact });
              }}
            >
              查看来源作品
            </Button>
            {confirmRevoke && (
              <DialogDescription>
                撤销 {selected.name} 后，使用它的运行沙箱会停止。已经保存的源码与作品版本仍然保留。
              </DialogDescription>
            )}
            {error && (
              <p role="alert" className="text-sm text-kb-danger">
                {error}
              </p>
            )}
            {confirmRevoke ? (
              <Button disabled={busy} onClick={() => void revoke()}>
                {busy ? '正在撤销…' : intent ? '核实撤销结果' : '确认撤销技能'}
              </Button>
            ) : (
              selected.status === 'active' && (
                <Button variant="ghost" onClick={() => setConfirmRevoke(true)}>
                  撤销技能
                </Button>
              )
            )}
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}
