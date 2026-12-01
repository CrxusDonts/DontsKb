import { BackendApiError } from '@dontskb/api-client';
import { DisclosureBody } from '@dontskb/ui/kit/disclosure-body';
import { Button } from '@dontskb/ui/kit/button';
import { Input } from '@dontskb/ui/kit/input';
import { useEffect, useRef, useState } from 'react';
import { SettingsListSkeleton } from '../../../ui/settings-list-skeleton';
import { SettingsGroup, SettingsRow } from '../../settings/settings-layout';
import { definitelyRejected } from '../runtime/operation-outcome';
import type {
  ExecutionMutation,
  ExecutionSettings,
  ExecutionSettingsApi,
  ExecutionValues,
} from './execution-settings-api';

type Field = keyof ExecutionValues;
type Draft = Record<Field, string>;
const fields: ReadonlyArray<{ key: Field; label: string; unit: string; min: number }> = [
  { key: 'activeMillis', label: '最长运行时间', unit: '分钟', min: 1 },
  { key: 'modelRequests', label: '最多模型请求', unit: '次', min: 1 },
  { key: 'toolCalls', label: '最多工具调用', unit: '次', min: 1 },
  { key: 'outputTokens', label: '最多输出 token', unit: 'token', min: 16384 },
];
function inDisplayUnits(field: Field, value: number) {
  return field === 'activeMillis' ? value / 60000 : value;
}
function makeDraft(values: ExecutionValues): Draft {
  return {
    activeMillis: String(values.activeMillis / 60000),
    modelRequests: String(values.modelRequests),
    toolCalls: String(values.toolCalls),
    outputTokens: String(values.outputTokens),
  };
}
function parseDraft(draft: Draft, bounds: ExecutionValues, original: ExecutionValues): ExecutionValues | null {
  for (const { key, min } of fields) {
    const n = Number(draft[key]);
    if (
      !draft[key].trim() ||
      !Number.isFinite(n) ||
      (key !== 'activeMillis' && !Number.isSafeInteger(n)) ||
      n < min ||
      n > inDisplayUnits(key, bounds[key]) ||
      (key !== 'activeMillis' && n > 2147483647)
    )
      return null;
  }
  const rawMillis = Number(draft.activeMillis) * 60000;
  const activeMillis =
    draft.activeMillis === String(original.activeMillis / 60000) ? original.activeMillis : Math.round(rawMillis);
  if (!Number.isSafeInteger(activeMillis) || Math.abs(rawMillis - activeMillis) > 0.000001) return null;
  return {
    activeMillis,
    modelRequests: Number(draft.modelRequests),
    toolCalls: Number(draft.toolCalls),
    outputTokens: Number(draft.outputTokens),
  };
}
export function ExecutionSettingsPanel(props: { api: ExecutionSettingsApi; scope: string }) {
  return <ScopedExecutionSettings key={props.scope} {...props} />;
}
function ScopedExecutionSettings({ api, scope }: { api: ExecutionSettingsApi; scope: string }) {
  const key = JSON.stringify(['dontskb:execution-settings-intent:v1', scope]);
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<ExecutionSettings | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [pending, setPending] = useState<ExecutionMutation | null>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as ExecutionMutation) : null;
    } catch {
      return null;
    }
  });
  const [message, setMessage] = useState('');
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  const sequence = useRef(0);
  const saving = useRef(false);
  async function load() {
    const serial = ++sequence.current;
    try {
      const result = await api.get();
      if (!alive.current || serial !== sequence.current) return;
      setData(result);
      setDraft(makeDraft(pending?.requested ?? result.requested));
      setMessage('');
      setConflict(false);
    } catch {
      if (alive.current && serial === sequence.current) setMessage('执行限制读取失败，请重试。');
    }
  }
  useEffect(() => {
    alive.current = true;
    void load();
    return () => {
      alive.current = false;
      sequence.current++;
    };
  }, [api]);
  function clearIntent(intent: ExecutionMutation) {
    try {
      const raw = localStorage.getItem(key);
      if (raw && (JSON.parse(raw) as ExecutionMutation).operationId === intent.operationId)
        localStorage.removeItem(key);
    } catch {
      /* Preserve unreadable or unavailable storage. */
    }
  }
  async function save(intent: ExecutionMutation) {
    if (saving.current || (pending && pending.operationId !== intent.operationId)) return;
    saving.current = true;
    setBusy(true);
    setMessage('');
    try {
      localStorage.setItem(key, JSON.stringify(intent));
      setPending(intent);
      const result = await api.put(intent);
      clearIntent(intent);
      if (!alive.current) return;
      setPending(null);
      setData(result);
      setDraft(makeDraft(result.requested));
      setConflict(false);
    } catch (error) {
      const rejected = definitelyRejected(error);
      if (rejected) {
        clearIntent(intent);
        if (alive.current) setPending(null);
      }
      if (!alive.current) return;
      if (error instanceof BackendApiError && error.status === 409) {
        setConflict(true);
        setMessage('设置已变化，草稿已保留。');
      } else setMessage(rejected ? '保存失败，请检查数值后重试。' : '保存结果尚未确认。');
    } finally {
      saving.current = false;
      if (alive.current) setBusy(false);
    }
  }
  const values = data && draft ? parseDraft(draft, data.deploymentBounds, pending?.requested ?? data.requested) : null;
  return (
    <SettingsGroup title="执行限制" description="新一轮处理时生效">
      <SettingsRow
        label="自定义执行上限"
        control={
          <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? '收起执行限制' : '展开执行限制'}
          </Button>
        }
      >
        <DisclosureBody open={open}>
          <div className="space-y-3">
            {!data && !message && <SettingsListSkeleton label="正在读取执行限制" />}
            {message && (
              <p role="alert" className="text-xs text-kb-danger">
                {message}
              </p>
            )}
            {!data && message && (
              <Button size="sm" variant="secondary" onClick={() => void load()}>
                重试
              </Button>
            )}
            {data && draft && (
              <>
                {fields.map(({ key: field, label, unit, min }) => (
                  <div key={field} className="flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor={`execution-${field}`} className="text-[13px]">
                      {label}
                      <span className="block text-xs text-kb-fg-muted">
                        范围：{min}–{inDisplayUnits(field, data.deploymentBounds[field])} {unit}
                        {data.limitedFields.includes(field) &&
                          `；当前生效 ${inDisplayUnits(field, data.effective[field])} ${unit}`}
                      </span>
                    </label>
                    <Input
                      aria-label={label}
                      id={`execution-${field}`}
                      type="number"
                      min={min}
                      max={inDisplayUnits(field, data.deploymentBounds[field])}
                      step={field === 'activeMillis' ? 'any' : 1}
                      value={draft[field]}
                      disabled={busy || !!pending}
                      onChange={event => setDraft({ ...draft, [field]: event.target.value })}
                      className="w-32 max-w-full"
                    />
                  </div>
                ))}
                {!values && <p className="text-xs text-kb-warning">请输入范围内的有效数值。</p>}
                <div className="flex flex-wrap gap-2">
                  {pending ? (
                    <Button size="sm" disabled={busy} onClick={() => void save(pending)}>
                      确认保存结果
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      disabled={busy || !values || conflict}
                      onClick={() => {
                        if (values)
                          void save({
                            operationId: crypto.randomUUID(),
                            baseRevision: data.revision,
                            requested: values,
                          });
                      }}
                    >
                      保存
                    </Button>
                  )}
                  {conflict && (
                    <Button size="sm" variant="secondary" disabled={busy} onClick={() => void load()}>
                      载入最新内容
                    </Button>
                  )}
                </div>
              </>
            )}
          </div>
        </DisclosureBody>
      </SettingsRow>
    </SettingsGroup>
  );
}
