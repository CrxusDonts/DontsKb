import { BackendApiError } from '@dontskb/api-client';
import { Badge } from '@dontskb/ui/kit/badge';
import { Button } from '@dontskb/ui/kit/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@dontskb/ui/kit/dialog';
import { Switch } from '@dontskb/ui/kit/switch';
import { Plus, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { isImeComposing } from '../../../ui/ime';
import { SettingsGroup, SettingsRow } from '../../settings/settings-layout';
import { SettingsListSkeleton } from '../settings/settings-list-skeleton';
import type { AgentSkillSummary, AgentSkillsApi } from './agent-skills-api';
import { SkillEditorDialog } from './skill-editor-dialog';
import { formatSkillSourceLabel } from './skill-frontmatter';
import { SkillImportDialog } from './skill-import-dialog';

type EditorState =
  | { kind: 'create' }
  | { kind: 'edit'; skill: AgentSkillSummary }
  | { kind: 'view'; skill: AgentSkillSummary };

function errorText(failure: unknown, fallback: string): string {
  if (failure instanceof BackendApiError && failure.desc) return failure.desc;
  return fallback;
}

export function AgentSkillsSettings({ api, scope }: { api: AgentSkillsApi; scope: string }) {
  const mounted = useRef(true);
  const composing = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const [items, setItems] = useState<AgentSkillSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [refreshSeq, setRefreshSeq] = useState(0);
  const [togglingIds, setTogglingIds] = useState<Record<string, boolean>>({});
  const [actionError, setActionError] = useState<string | null>(null);

  const [editor, setEditor] = useState<EditorState | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AgentSkillSummary | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setFailed(false);
    setActionError(null);
    void api
      .list(undefined, controller.signal)
      .then(result => {
        if (!controller.signal.aborted) setItems(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [api, scope, refreshSeq]);

  const builtinSkills = useMemo(() => items.filter(item => item.builtin), [items]);
  const userSkills = useMemo(() => items.filter(item => !item.builtin), [items]);

  async function handleToggle(skill: AgentSkillSummary, nextEnabled: boolean) {
    if (togglingIds[skill.id]) return;
    setTogglingIds(prev => ({ ...prev, [skill.id]: true }));
    setActionError(null);
    try {
      const updated = await api.setEnabled(skill.id, nextEnabled);
      if (!mounted.current) return;
      setItems(prev => prev.map(item => (item.id === updated.id ? updated : item)));
    } catch (failure) {
      if (!mounted.current) return;
      setActionError(errorText(failure, `切换「${skill.name}」状态失败，请重试。`));
    } finally {
      if (mounted.current) {
        setTogglingIds(prev => {
          const next = { ...prev };
          delete next[skill.id];
          return next;
        });
      }
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.remove(deleteTarget.id);
      if (!mounted.current) return;
      setItems(prev => prev.filter(item => item.id !== deleteTarget.id));
      setDeleteTarget(null);
    } catch (failure) {
      if (!mounted.current) return;
      setDeleteError(errorText(failure, '删除技能失败，请重试。'));
    } finally {
      if (mounted.current) setDeleting(false);
    }
  }

  function formatDescription(skill: AgentSkillSummary): string {
    const desc = skill.description.length > 140 ? `${skill.description.slice(0, 140).trimEnd()}…` : skill.description;
    const parts = [desc];
    if (!skill.builtin) parts.push(formatSkillSourceLabel(skill.sourceKind));
    if (skill.fileCount > 0) parts.push(`${skill.fileCount} 个附带文件`);
    return parts.join(' · ');
  }

  return (
    <section aria-label="技能" className="min-w-0">
      <header className="mb-2 flex min-h-7 flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 text-[12px] font-normal text-kb-fg-muted">技能</h2>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" variant="secondary" onClick={() => setImportOpen(true)}>
            <Upload aria-hidden className="size-3.5" />
            导入技能
          </Button>
          <Button size="sm" variant="primary" onClick={() => setEditor({ kind: 'create' })}>
            <Plus aria-hidden className="size-3.5" />
            新建技能
          </Button>
        </div>
      </header>

      <SettingsGroup>
        <SettingsRow
          label="Agent 技能"
          description="基于标准 SKILL.md 编写或导入技能。启用后在普通对话与沙箱任务中自动可用，也可在发送消息时指定使用。"
        />
        {actionError && (
          <div role="alert" className="border-b border-kb-line bg-kb-danger-tint px-3.5 py-2 text-xs text-kb-danger">
            {actionError}
          </div>
        )}
        {loading && items.length === 0 && <SettingsListSkeleton label="正在读取技能" />}
        {failed && (
          <SettingsRow
            label="未能读取技能"
            control={
              <Button size="sm" variant="secondary" onClick={() => setRefreshSeq(v => v + 1)}>
                重试
              </Button>
            }
          />
        )}
      </SettingsGroup>

      {(!loading || items.length > 0) && !failed && builtinSkills.length > 0 && (
        <SettingsGroup title="内置技能">
          {builtinSkills.map(skill => (
            <SettingsRow
              key={skill.id}
              label={skill.name}
              description={formatDescription(skill)}
              control={
                <div className="flex items-center gap-2">
                  <Badge tone="neutral">只读</Badge>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`查看 ${skill.name}`}
                    onClick={() => setEditor({ kind: 'view', skill })}
                  >
                    查看
                  </Button>
                  <Switch
                    aria-label={`启用 ${skill.name}`}
                    checked={skill.enabled}
                    disabled={!!togglingIds[skill.id]}
                    onCheckedChange={checked => void handleToggle(skill, checked)}
                  />
                </div>
              }
            />
          ))}
        </SettingsGroup>
      )}

      {(!loading || items.length > 0) && !failed && (
        <SettingsGroup title="我的技能">
          {userSkills.length === 0 ? (
            <SettingsRow
              label="还没有自定义技能"
              description="支持直接粘贴 GitHub 仓库链接一键导入，或上传本地 .md / .zip 与手动新建 SKILL.md。"
              control={
                <div className="flex items-center gap-1.5">
                  <Button size="sm" variant="ghost" onClick={() => setImportOpen(true)}>
                    导入
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setEditor({ kind: 'create' })}>
                    新建技能
                  </Button>
                </div>
              }
            />
          ) : (
            userSkills.map(skill => (
              <SettingsRow
                key={skill.id}
                label={skill.name}
                description={formatDescription(skill)}
                control={
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`编辑 ${skill.name}`}
                      onClick={() => setEditor({ kind: 'edit', skill })}
                    >
                      编辑
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`删除 ${skill.name}`}
                      onClick={() => {
                        setDeleteError(null);
                        setDeleteTarget(skill);
                      }}
                    >
                      删除
                    </Button>
                    <Switch
                      aria-label={`启用 ${skill.name}`}
                      checked={skill.enabled}
                      disabled={!!togglingIds[skill.id]}
                      onCheckedChange={checked => void handleToggle(skill, checked)}
                    />
                  </div>
                }
              />
            ))
          )}
        </SettingsGroup>
      )}

      {editor && (
        <SkillEditorDialog
          api={api}
          skillId={editor.kind === 'create' ? null : editor.skill.id}
          initialName={editor.kind === 'create' ? undefined : editor.skill.name}
          readOnly={editor.kind === 'view'}
          onSaved={() => setRefreshSeq(v => v + 1)}
          onClose={() => setEditor(null)}
        />
      )}

      {importOpen && (
        <SkillImportDialog
          api={api}
          onImported={() => setRefreshSeq(v => v + 1)}
          onClose={() => setImportOpen(false)}
        />
      )}

      {deleteTarget && (
        <Dialog
          open
          onOpenChange={open => {
            if (!open && !deleting) {
              setDeleteTarget(null);
              setDeleteError(null);
            }
          }}
        >
          <DialogContent
            size="sm"
            aria-describedby={undefined}
            onEscapeKeyDown={event => {
              if (composing.current || isImeComposing(event) || deleting) event.preventDefault();
            }}
            onCompositionStartCapture={() => {
              composing.current = true;
            }}
            onCompositionEndCapture={() => {
              composing.current = false;
            }}
          >
            <DialogHeader>
              <DialogTitle>删除技能「{deleteTarget.name}」？</DialogTitle>
              <DialogDescription>
                删除后该技能及其附带文件将被永久移除，后续任务将无法再加载它。此操作不可撤销。
              </DialogDescription>
            </DialogHeader>
            {deleteError && (
              <p role="alert" className="m-0 rounded-kb-control bg-kb-danger-tint px-3 py-2 text-xs text-kb-danger">
                {deleteError}
              </p>
            )}
            <DialogFooter>
              <Button variant="ghost" disabled={deleting} onClick={() => setDeleteTarget(null)}>
                取消
              </Button>
              <Button variant="danger" busy={deleting} disabled={deleting} onClick={() => void handleConfirmDelete()}>
                {deleting ? '正在删除…' : '确认删除'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}
