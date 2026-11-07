import {
  ArchiveIcon,
  ArrowRightIcon,
  CardsIcon,
  CheckCircleIcon,
  LinkIcon,
  PlusCircleIcon,
  SparkleIcon,
  StackIcon,
  TrayIcon,
  XIcon,
} from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { legacyAgentEnabled, personalAgentEnabled } from '../../app/capabilities';
import { useBackendClient } from '../../app/providers';
import { registerDesktopDeparture } from '../../platform/desktop-lifecycle';
import { getPlatform } from '../../platform/runtime';
import { Button } from '../../ui/button';
import { Checkbox } from '../../ui/checkbox';
import { InlineNotice } from '../../ui/inline-notice';
import { Input } from '../../ui/input';
import { PagePicker } from '../../ui/page-picker';
import { Select } from '../../ui/select';
import { attachSelectionToAgent } from '../agent/agent-provider';
import { ContextAgentSidebar } from '../personal-agent/context-sidebar';
import { authSession } from '../auth/auth-client';
import { useLogoutDeparture } from '../auth/logout-button';
import { type Capture, type CaptureApi, type CaptureFilters, captureKeys, useCaptureDetailApi } from './capture-api';
import { captureCardCopy, captureKindLabels, captureSourceLabels } from './capture-card';
import { CaptureComposerHost, CaptureMobileCollectButton } from './capture-compose-surface';
import { CaptureDetail } from './capture-detail';
import { CaptureDocumentContent } from './capture-document-dialog';
import { captureStateLabels } from './capture-filters';
import { CaptureInbox } from './capture-inbox';
import {
  type BatchInput,
  type CaptureWorkflowApi,
  CaptureWorkflowConflict,
  CaptureWorkflowRejected,
  createCaptureWorkflowApi,
  type MergePreview,
  type MergeReceipt,
  type Suggestion,
} from './capture-workflow-api';

export function CaptureWorkbench({
  filters: rawFilters,
  onFiltersChange,
  api: captureApi,
  workflowApi: override,
  initialId,
  inlineNavigation = false,
}: {
  filters: CaptureFilters;
  onFiltersChange: (value: CaptureFilters) => void;
  api?: CaptureApi | undefined;
  workflowApi?: CaptureWorkflowApi | undefined;
  initialId?: string | undefined;
  inlineNavigation?: boolean | undefined;
}) {
  const nativeMobile = getPlatform().kind === 'mobile';
  const [agentOpen,setAgentOpen]=useState(false);
  const filters = useMemo(
    () =>
      rawFilters.trashed
        ? rawFilters
        : { ...rawFilters, organizationState: rawFilters.organizationState ?? ('pending' as const) },
    [rawFilters],
  );
  const client = useBackendClient();
  const api = useMemo(() => override ?? createCaptureWorkflowApi(client), [override, client]);
  const detailApi = useCaptureDetailApi();
  const cache = useQueryClient();
  const [items, setItems] = useState<Capture[]>([]);
  const selectionScope = JSON.stringify(captureKeys.list(filters));
  const selectionCacheKey = ['captures', 'workbench', 'selection'] as const;
  const [checked, setChecked] = useState<string[]>(() => {
    const saved = cache.getQueryData<{ scope: string; checked: string[] }>(selectionCacheKey);
    return saved?.scope === selectionScope ? saved.checked : [];
  });
  const [mobileInspector, setMobileInspector] = useState(Boolean(initialId));
  const [activeId, setActiveId] = useState<string | null>(initialId ?? null);
  const [mode, setMode] = useState<'overview' | 'merge' | 'append' | 'link'>('overview');
  const [title, setTitle] = useState('整理的资料');
  const [parentId, setParentId] = useState('');
  const [documentId, setDocumentId] = useState('');
  const [preview, setPreview] = useState<MergePreview | null>(null);
  const [result, setResult] = useState<MergeReceipt | null>(null);
  const [aiSeed, setAiSeed] = useState<MergePreview | null>(null);
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [command, setCommand] = useState<BatchInput | null>(null);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [confirmUnknown, setConfirmUnknown] = useState(false);
  const router = useRouter({ warn: false });
  const registerLogoutDeparture = useLogoutDeparture();
  const readingPosition = useRef<{ top: number; id: string } | null>(null);
  const departure = useRef<() => Promise<boolean>>(async () => true);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const registerDeparture = useCallback((guard: () => Promise<boolean>) => {
    departure.current = guard;
    return () => {
      departure.current = async () => true;
    };
  }, []);
  const current = useQuery({
    queryKey: captureKeys.detail(activeId ?? ''),
    queryFn: () => detailApi.get(activeId!),
    enabled: !!activeId,
    refetchOnWindowFocus: false,
  });
  const pages = useQuery({
    queryKey: ['capture-workbench', 'page-paths'],
    queryFn: () => api.pages(),
    enabled: checked.length > 0,
    refetchOnWindowFocus: false,
  });
  const onItems = useCallback((next: Capture[]) => setItems(next), []);
  const selected = checked
    .map(id => cache.getQueryData<Capture>(captureKeys.detail(id)) ?? items.find(item => item.id === id))
    .filter((item): item is Capture => !!item);
  const aiRunning = suggestion !== null && ['queued', 'running'].includes(suggestion.status);
  const frozen = busy || aiRunning || !!command || confirmUnknown || !!(aiSeed && !suggestion);
  const frozenRef = useRef(frozen);
  frozenRef.current = frozen;
  const leave = useRef(async () => true);
  leave.current = async () => {
    if (frozenRef.current) {
      setError('请先确认当前操作结果或停止 AI 生成，再离开。');
      return false;
    }
    return departure.current();
  };
  useEffect(
    () => registerLogoutDeparture(() => leave.current(), { isBusy: () => frozenRef.current }),
    [registerLogoutDeparture],
  );
  useEffect(() => registerDesktopDeparture(() => leave.current()), []);
  useEffect(
    () => router?.history.block({ enableBeforeUnload: false, blockerFn: async () => !(await leave.current()) }),
    [router],
  );
  useEffect(() => {
    const before = (event: BeforeUnloadEvent) => {
      if (frozenRef.current) event.preventDefault();
    };
    window.addEventListener('beforeunload', before);
    return () => window.removeEventListener('beforeunload', before);
  }, []);
  const invalidate = async () => {
    await cache.invalidateQueries({ queryKey: ['captures'] });
    await cache.invalidateQueries({ queryKey: ['document-tree'] });
  };
  const resetReview = () => {
    setAiSeed(null);
    setPreview(null);
    setSuggestion(null);
    setError(null);
    setResult(null);
    setStatus('');
    setMode('overview');
  };
  const guard = async () => !frozen && (await departure.current());
  const toggle = async (id: string) => {
    if (!(await guard())) return;
    resetReview();
    setActiveId(null);
    setChecked(previous =>
      previous.includes(id)
        ? previous.filter(item => item !== id)
        : previous.length < 50
          ? [...previous, id]
          : previous,
    );
  };
  const inspect = async (capture: Capture) => {
    if (!(await guard())) return;
    readingPosition.current = { top: window.scrollY, id: capture.id };
    setMobileInspector(true);
    resetReview();
    cache.setQueryData(selectionCacheKey, { scope: selectionScope, checked });
    cache.setQueryDefaults(['captures', 'position'], { gcTime: Infinity });
    cache.setQueryData(['captures', 'position', selectionScope], {
      scrollTop: window.scrollY,
      activeCaptureId: capture.id,
    });
    if (router && !inlineNavigation)
      await router.navigate({
        to: '/captures/$captureId',
        params: { captureId: capture.id },
        search: filters,
        resetScroll: false,
      });
    else setActiveId(capture.id);
  };
  const changeFilters = async (value: CaptureFilters) => {
    if (!(await guard())) return;
    setMobileInspector(false);
    resetReview();
    setChecked([]);
    setActiveId(null);
    setNeedsRefresh(false);
    onFiltersChange(value);
  };
  const filterKey = JSON.stringify(filters);
  const previousInitialId = useRef(initialId);
  useEffect(() => {
    if (previousInitialId.current !== initialId) {
      previousInitialId.current = initialId;
      setActiveId(initialId ?? null);
      setMobileInspector(Boolean(initialId));
      resetReview();
    }
  }, [initialId]);
  const previousFilterKey = useRef(filterKey);
  useEffect(() => {
    if (previousFilterKey.current !== filterKey) {
      previousFilterKey.current = filterKey;
      setChecked([]);
      setActiveId(null);
      cache.setQueryData(selectionCacheKey, { scope: selectionScope, checked: [] });
      resetReview();
    } else cache.setQueryData(selectionCacheKey, { scope: selectionScope, checked });
  }, [filterKey, checked]);
  useEffect(() => {
    if (!aiRunning || !suggestion) return;
    let stopped = false;
    const poll = async () => {
      try {
        const next = await api.suggestion(suggestion.clientOperationId);
        if (!stopped) {
          setSuggestion(next);
          setError(null);
        }
      } catch (failure) {
        if (!stopped) setError(failure instanceof Error ? failure.message : '无法读取 AI 建议，请重试。');
      }
    };
    const timer = window.setInterval(() => void poll(), 2000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [api, aiRunning, suggestion?.clientOperationId]);
  const fail = (failure: unknown) => {
    if (failure instanceof CaptureWorkflowRejected) {
      setCommand(null);
      setConfirmUnknown(false);
      setAiSeed(null);
    }
    if (!alive.current) return;
    setError(failure instanceof Error ? failure.message : '操作未完成，请重试。');
    if (failure instanceof CaptureWorkflowConflict) {
      setNeedsRefresh(true);
      setCommand(null);
      setPreview(null);
      setConfirmUnknown(false);
    }
  };
  const refresh = async () => {
    await invalidate();
    setNeedsRefresh(false);
    setChecked([]);
    setCommand(null);
    setConfirmUnknown(false);
    resetReview();
  };
  const batch = async (action: BatchInput['action'], explicit?: Capture[]) => {
    const captures = explicit ?? selected;
    if ((!command && !captures.length) || needsRefresh) return;
    const input = command ?? {
      clientOperationId: crypto.randomUUID(),
      items: captures.map(item => ({ id: item.id, baseRevision: item.revision })),
      action,
      ...(action === 'link' ? { documentId } : {}),
    };
    setCommand(input);
    setBusy(true);
    setError(null);
    try {
      const receipt = await api.batch(input);
      if (!alive.current) return;
      setCommand(null);
      setChecked([]);
      setActiveId(null);
      setMobileInspector(false);
      setMode('overview');
      setStatus(
        `${receipt.items.length} 张卡片${action === 'archive' ? '已归档' : action === 'restore' ? '已恢复' : '已关联页面'}。`,
      );
      await invalidate();
    } catch (failure) {
      fail(failure);
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  const prepare = async (ai = false) => {
    if (ai && !legacyAgentEnabled) return;
    if (!selected.length || (mode === 'append' ? !documentId : !title.trim()) || needsRefresh) return;
    setBusy(true);
    setError(null);
    try {
      const next =
        (ai ? aiSeed : null) ??
        (mode === 'append' && api.appendPreview
          ? await api.appendPreview({
              clientOperationId: crypto.randomUUID(),
              items: selected.map(item => ({ id: item.id, baseRevision: item.revision })),
              targetDocumentId: documentId,
            })
          : await api.preview({
              clientOperationId: crypto.randomUUID(),
              items: selected.map(item => ({ id: item.id, baseRevision: item.revision })),
              title: title.trim(),
              parentId: parentId || null,
            }));
      if (!alive.current) return;
      if (ai) {
        setAiSeed(next);
        setPreview(null);
        setSuggestion(await api.suggest(next.clientOperationId));
      } else {
        setSuggestion(null);
        setPreview(next);
      }
    } catch (failure) {
      fail(failure);
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  const adopt = async () => {
    if (!suggestion) return;
    setBusy(true);
    setError(null);
    try {
      const next = await api.adopt(suggestion.clientOperationId);
      if (alive.current) {
        setPreview(next);
        setSuggestion(null);
        setAiSeed(null);
      }
    } catch (failure) {
      fail(failure);
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  const confirm = async () => {
    if (!preview) return;
    setBusy(true);
    setError(null);
    setConfirmUnknown(true);
    try {
      const receipt = await api.confirm(preview);
      if (!alive.current) return;
      setMobileInspector(true);
      setResult(receipt);
      setPreview(null);
      setChecked([]);
      setActiveId(null);
      setConfirmUnknown(false);
      await invalidate();
    } catch (failure) {
      fail(failure);
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  const beginSingle = async () => {
    if (!current.data || !(await guard())) return;
    resetReview();
    setTitle(current.data.displayTitle);
    setActiveId(null);
    setMobileInspector(true);
    setChecked([current.data.id]);
    setMode('merge');
  };
  const selectLoaded = async () => {
    if (!(await guard())) return;
    resetReview();
    setActiveId(null);
    setChecked(items.slice(0, 50).map(item => item.id));
  };
  const back = async () => {
    if (!(await guard())) return;
    setMobileInspector(false);
    resetReview();
    setChecked([]);
    cache.setQueryData(selectionCacheKey, { scope: selectionScope, checked: [] });
    setActiveId(null);
    if (initialId && router) {
      await router.navigate({ to: '/captures', search: filters, resetScroll: false });
    }
    const position = readingPosition.current;
    if (position)
      requestAnimationFrame(() => {
        window.scrollTo({ top: position.top, behavior: 'instant' });
        document
          .querySelector<HTMLElement>(`[data-capture-id="${CSS.escape(position.id)}"] .capture-card-detail`)
          ?.focus({ preventScroll: true });
      });
  };
  const closeDetail = async () => {
    if (!(await guard())) return;
    setMobileInspector(false);
    setActiveId(null);
    resetReview();
    cache.setQueryData(selectionCacheKey, { scope: selectionScope, checked });
    if (initialId && router) await router.navigate({ to: '/captures', search: filters, resetScroll: false });
  };
  const handToAgent = async () => {
    const capture = current.data;
    const isCurrentAccount = authSession.createSessionGuard();
    if (!capture || !(await guard()) || !alive.current || !isCurrentAccount()) return;
    // Source material stays distinct from link previews and AI enrichment.
    const text = [
      `原始输入\n${capture.rawText || '（此卡片没有文字输入）'}`,
      ...(capture.sourceUrl ? [`来源网址\n${capture.sourceUrl}`] : []),
      ...(capture.note ? [`我的备注\n${capture.note}`] : []),
      `收集卡片\n${getPlatform().apiOrigin}/captures/${capture.id}`,
    ].join('\n\n');
    if (text.length > 100_000) {
      setError('原始内容超过 Agent 单份材料长度上限，请先选择需要处理的部分。');
      return;
    }
    attachSelectionToAgent({ title: capture.displayTitle.slice(0, 300), text });
  };
  return (
    <div
      className="capture-workbench-container min-w-0 text-foreground"
      data-native-mobile={nativeMobile}
      data-batch-panel-open={mobileInspector && !activeId}
      data-detail-open={Boolean(activeId)}
      data-testid="capture-workbench"
    >
      <CaptureComposerHost />
      {nativeMobile && !filters.trashed && !checked.length ? <CaptureMobileCollectButton disabled={frozen} /> : null}
      <div className="capture-workbench-heading">
        <div>
          <h2 className="capture-workbench-title">
            {filters.trashed ? '收集回收站' : nativeMobile ? '收集箱' : '收集整理工作台'}
          </h2>
          <p className="capture-workbench-description">
            {checked.length
              ? `已选择 ${checked.length} 张 · 最多 50 张`
              : nativeMobile
                ? captureStateLabels[filters.organizationState ?? 'pending']
                : `${captureStateLabels[filters.organizationState ?? 'pending']} · 查看原文，再把零散素材整理成页`}
          </p>
        </div>
        <div className="capture-heading-actions">
          {nativeMobile && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="待提交分享"
              title="待提交分享"
              onClick={() => window.dispatchEvent(new Event('dontskb:mobile-shares-open'))}
            >
              <TrayIcon size={20} aria-hidden="true" />
            </Button>
          )}
          {!nativeMobile && (
            <Button
              variant="primary"
              aria-label="新建收集"
              onClick={event => {
                // Safari does not focus buttons on pointer clicks; restore this opener on close.
                event.currentTarget.focus({ preventScroll: true });
                window.dispatchEvent(new Event('dontskb:capture-compose'));
              }}
            >
              <PlusCircleIcon size={18} aria-hidden="true" />
              快捷收集
            </Button>
          )}
          <Button
            variant="ghost"
            size={nativeMobile ? 'icon' : 'md'}
            aria-label="选择已加载卡片"
            title="选择已加载卡片"
            disabled={frozen || !items.length || Boolean(filters.trashed)}
            onClick={() => void selectLoaded()}
          >
            {nativeMobile ? <CheckCircleIcon size={20} aria-hidden="true" /> : '选择已加载卡片'}
          </Button>
        </div>
      </div>

      <div className="capture-workbench-filters" aria-label="收集整理筛选">
        <div className="capture-kind-tabs" role="group" aria-label="按类型筛选">
          {Object.entries({ '': '全部', ...captureKindLabels }).map(([kind, label]) => (
            <Button
              key={kind}
              size="sm"
              variant="ghost"
              aria-pressed={(filters.kind ?? '') === kind}
              disabled={frozen}
              onClick={() => {
                const next = { ...filters };
                if (kind) next.kind = kind as Capture['kind'];
                else delete next.kind;
                void changeFilters(next);
              }}
            >
              {label}
            </Button>
          ))}
        </div>
        <Select
          aria-label="整理状态"
          value={filters.trashed ? 'trashed' : (filters.organizationState ?? 'pending')}
          disabled={frozen}
          onValueChange={state => {
            const { trashed: _trashed, unorganized: _unorganized, ...rest } = filters;
            void changeFilters(
              state === 'trashed'
                ? { ...rest, trashed: true }
                : { ...rest, organizationState: state as keyof typeof captureStateLabels },
            );
          }}
        >
          {Object.entries(captureStateLabels).map(([state, label]) => (
            <option key={state} value={state}>
              {label}
            </option>
          ))}
          <option value="trashed">收集回收站</option>
        </Select>
        <Select
          aria-label="按来源筛选"
          value={filters.source ?? ''}
          disabled={frozen}
          onValueChange={source => {
            const next = { ...filters };
            if (source) next.source = source as Capture['source'];
            else delete next.source;
            void changeFilters(next);
          }}
        >
          <option value="">全部来源</option>
          {Object.entries(captureSourceLabels).map(([source, label]) => (
            <option key={source} value={source}>
              {label}
            </option>
          ))}
        </Select>
        <label className="capture-workbench-search">
          <span className="sr-only">搜索收集</span>
          <Input
            type="search"
            value={filters.query ?? ''}
            disabled={frozen}
            placeholder="搜索收集内容或原网址…"
            onChange={event => void changeFilters({ ...filters, query: event.target.value })}
          />
        </label>
      </div>
      {checked.length ? (
        <div className="capture-selection-bar" role="group" aria-label="批量整理操作">
          <Checkbox
            checked={checked.length === Math.min(items.length, 50)}
            mixed={checked.length > 0 && checked.length < Math.min(items.length, 50)}
            aria-label="全选已加载卡片"
            disabled={frozen}
            onChange={() => void (checked.length === Math.min(items.length, 50) ? back() : selectLoaded())}
          />
          <span className="capture-selection-count">
            已选择 {checked.length} 张卡片 <small>（上限 50）</small>
          </span>
          <Button
            disabled={frozen || needsRefresh || Boolean(preview) || Boolean(result)}
            onClick={() => {
              void guard().then(ok => {
                if (ok) {
                  setActiveId(null);
                  setMode('link');
                  setMobileInspector(true);
                }
              });
            }}
          >
            <LinkIcon size={16} aria-hidden="true" />
            关联至已有页面
          </Button>
          <Button
            className="capture-selection-merge"
            variant="primary"
            disabled={frozen || Boolean(preview) || Boolean(result)}
            onClick={() => {
              void guard().then(ok => {
                if (!ok) return;
                setActiveId(null);
                setMobileInspector(true);
              });
            }}
          >
            <SparkleIcon size={16} aria-hidden="true" />
            整理选中
          </Button>
          <Button
            disabled={frozen || needsRefresh || Boolean(preview) || Boolean(result)}
            onClick={() =>
              void batch(selected.every(item => item.organizationState === 'archived') ? 'restore' : 'archive')
            }
          >
            <ArchiveIcon size={16} aria-hidden="true" />
            {selected.every(item => item.organizationState === 'archived') ? '恢复选中' : '批量归档'}
          </Button>
          <Button
            className="capture-selection-dismiss"
            variant="ghost"
            size="icon"
            aria-label="取消选择"
            disabled={frozen}
            onClick={() => void back()}
          >
            <XIcon size={18} aria-hidden="true" />
          </Button>
        </div>
      ) : null}
      <div
        data-inspector-open={mobileInspector}
        data-detail-open={Boolean(activeId)}
        data-merge-open={mode === 'merge' && checked.length > 0 && !activeId}
        className={`capture-workbench grid min-w-0 gap-6 ${activeId || checked.length || result ? 'has-inspector' : ''}`}
      >
        <section className="capture-workbench-stream min-w-0" aria-label="整理卡片流">
          {status ? (
            <InlineNotice tone="success" className="mb-4">
              {status}
            </InlineNotice>
          ) : null}
          {mode === 'merge' && checked.length > 0 && !activeId ? (
            <div className="capture-merge-materials">
              <h3 className="my-2 text-sm font-medium">原文顺序</h3>
              <p className="text-xs leading-5 text-muted">每张卡片保留一节。移出此批次不会删除卡片。</p>
              <ol className="m-0 flex list-none flex-col gap-2 p-0">
                {selected.map((capture, index) => (
                  <li key={capture.id} className="capture-merge-material">
                    <div className="capture-merge-material-copy">
                      <span>
                        {index + 1} · {captureKindLabels[capture.kind]} · {captureSourceLabels[capture.source]}
                      </span>
                      <h4>{capture.displayTitle}</h4>
                      <p>{captureCardCopy(capture).summary}</p>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`上移 ${capture.displayTitle}`}
                      disabled={frozen || Boolean(preview) || Boolean(result) || index === 0}
                      onClick={() => {
                        const next = [...checked];
                        [next[index - 1], next[index]] = [next[index]!, next[index - 1]!];
                        setChecked(next);
                        setSuggestion(null);
                        setAiSeed(null);
                      }}
                    >
                      ↑
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`下移 ${capture.displayTitle}`}
                      disabled={frozen || Boolean(preview) || Boolean(result) || index === selected.length - 1}
                      onClick={() => {
                        const next = [...checked];
                        [next[index], next[index + 1]] = [next[index + 1]!, next[index]!];
                        setChecked(next);
                        setSuggestion(null);
                        setAiSeed(null);
                      }}
                    >
                      ↓
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`移出 ${capture.displayTitle}`}
                      disabled={frozen || Boolean(preview) || Boolean(result)}
                      onClick={() => {
                        if (checked.length === 1) setMobileInspector(false);
                        setChecked(checked.filter(id => id !== capture.id));
                        setSuggestion(null);
                        setAiSeed(null);
                      }}
                    >
                      移出
                    </Button>
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
          <div hidden={mode === 'merge' && checked.length > 0 && !activeId}>
            <CaptureInbox
              restorePosition={!initialId}
              api={captureApi}
              filters={filters}
              onFiltersChange={value => void changeFilters(value)}
              onCollect={() => window.dispatchEvent(new Event('dontskb:capture-compose'))}
              workbench={{
                disabled: frozen || Boolean(filters.trashed),
                checked,
                activeId,
                toggle: id => {
                  if (!filters.trashed) void toggle(id);
                },
                inspect: capture => void inspect(capture),
                onItems,
              }}
            />
          </div>
        </section>
        <aside className="capture-workbench-inspector min-w-0" aria-label="整理操作与详情">
          {!activeId ? (
            <header className="capture-inspector-heading">
              <SparkleIcon size={19} aria-hidden="true" />
              <strong>整理与归纳方案</strong>
              <span>{checked.length ? `已联动 ${checked.length} 项卡片` : '等待选择材料'}</span>
            </header>
          ) : null}
          <div className="capture-inspector-content">
            {error ? (
              <InlineNotice
                tone="error"
                className="mb-4"
                action={
                  needsRefresh ? (
                    <Button onClick={() => void refresh()}>刷新并重新选择</Button>
                  ) : command ? (
                    <Button disabled={busy} onClick={() => void batch(command.action)}>
                      重试同一操作
                    </Button>
                  ) : aiSeed && !suggestion ? (
                    <Button disabled={busy} onClick={() => void prepare(true)}>
                      重试同一 AI 任务
                    </Button>
                  ) : undefined
                }
              >
                {error}
              </InlineNotice>
            ) : null}
            {result ? (
              <div>
                <h2 className="mt-0 text-lg">整理完成</h2>
                <p className="text-sm leading-6 text-muted">
                  {result.items.length} 张卡片已整理并关联到同一页面，原始材料仍保留。
                </p>
                <a className="inline-flex min-h-11 items-center text-accent" href={result.webPath}>
                  打开整理页面 →
                </a>
                <Button className="mt-4 w-full" variant="primary" onClick={() => void back()}>
                  继续整理
                </Button>
              </div>
            ) : preview ? (
              <div>
                <h2 className="mt-0 text-lg">确认整理页</h2>
                <p className="text-sm font-medium">{preview.title}</p>
                <p className="text-xs leading-6 text-muted">
                  {preview.items.length} 张卡片 → {preview.mode === 'append' ? '追加到已有页面' : '1 个页面'} ·
                  确认后一起进入已整理
                </p>
                <CaptureDocumentContent
                  {...(preview.content ? { content: preview.content } : { markdown: preview.markdown ?? '' })}
                />
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button variant="primary" busy={busy} disabled={busy || needsRefresh} onClick={() => void confirm()}>
                    {confirmUnknown ? '重试同一预览' : preview.mode === 'append' ? '确认追加到页面' : '确认生成页面'}
                  </Button>
                  <Button disabled={busy || confirmUnknown} onClick={() => setPreview(null)}>
                    返回调整
                  </Button>
                </div>
              </div>
            ) : checked.length && !activeId ? (
              <div>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="m-0 text-lg">整理 {checked.length} 张卡片</h2>
                  <Button size="sm" variant="ghost" disabled={frozen} onClick={() => void back()}>
                    返回卡片流
                  </Button>
                </div>
                {selected.some(item => item.organizationState === 'archived') ? (
                  <>
                    <p className="text-sm leading-6 text-muted">恢复后回到归档前的整理状态。</p>
                    <Button variant="primary" disabled={frozen || needsRefresh} onClick={() => void batch('restore')}>
                      恢复选中卡片
                    </Button>
                  </>
                ) : (
                  <>
                    {mode === 'overview' ? (
                      <div className="capture-organize-overview flex flex-col gap-3">
                        <div className="capture-selected-materials">
                          <span>包含原材料</span>
                          {selected.map(item => (
                            <div key={item.id}>
                              <CardsIcon size={14} aria-hidden="true" />
                              <span>{item.displayTitle}</span>
                              <small>{captureKindLabels[item.kind]}</small>
                            </div>
                          ))}
                        </div>
                        <p className="m-0 text-sm leading-6 text-muted">
                          将材料合成一页，或关联到已有页面。暂时不需要的内容可以归档。
                        </p>
                        <Button variant="primary" disabled={frozen || needsRefresh} onClick={() => setMode('merge')}>
                          合并为一个页面
                        </Button>
                        {api.appendPreview && (
                          <Button disabled={frozen || needsRefresh} onClick={() => setMode('append')}>
                            追加到已有页面
                          </Button>
                        )}
                        <Button disabled={frozen || needsRefresh} onClick={() => setMode('link')}>
                          关联已有页面
                        </Button>
                        <Button variant="ghost" disabled={frozen || needsRefresh} onClick={() => void batch('archive')}>
                          归档选中卡片
                        </Button>
                      </div>
                    ) : mode === 'link' ? (
                      <div className="flex flex-col gap-3">
                        <label className="text-sm">
                          目标页面
                          <PagePicker
                            aria-label="关联目标页面"
                            value={documentId}
                            onValueChange={setDocumentId}
                            disabled={frozen || pages.isPending}
                          >
                            <option value="">选择页面</option>
                            {pages.data?.map(page => (
                              <option key={page.id} value={page.id}>
                                {page.title}
                              </option>
                            ))}
                          </PagePicker>
                        </label>
                        <Button
                          variant="primary"
                          disabled={frozen || !documentId || needsRefresh}
                          onClick={() => void batch('link')}
                        >
                          确认关联 {checked.length} 张卡片
                        </Button>
                        <Button variant="ghost" disabled={frozen} onClick={() => setMode('overview')}>
                          返回整理方式
                        </Button>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-4">
                        {mode === 'append' ? (
                          <label className="flex flex-col gap-2 text-sm">
                            追加目标页面
                            <PagePicker
                              aria-label="追加目标页面"
                              value={documentId}
                              disabled={frozen || pages.isPending}
                              onValueChange={setDocumentId}
                            >
                              <option value="">选择页面</option>
                              {pages.data?.map(page => (
                                <option key={page.id} value={page.id}>
                                  {page.title}
                                </option>
                              ))}
                            </PagePicker>
                            <span className="text-xs text-muted">
                              保留目标原有正文，在结尾追加原始材料；预览包含完整合并结果。
                            </span>
                          </label>
                        ) : (
                          <>
                            <label className="flex flex-col gap-2 text-sm">
                              页面标题
                              <Input
                                aria-label="整理页面标题"
                                value={title}
                                maxLength={200}
                                disabled={frozen}
                                onChange={event => {
                                  setTitle(event.target.value);
                                  setSuggestion(null);
                                  setAiSeed(null);
                                }}
                              />
                            </label>
                            <label className="flex flex-col gap-2 text-sm">
                              放到哪里
                              <PagePicker
                                aria-label="整理页面位置"
                                value={parentId}
                                disabled={frozen || pages.isPending}
                                onValueChange={value => {
                                  setParentId(value);
                                  setSuggestion(null);
                                  setAiSeed(null);
                                }}
                              >
                                <option value="">工作区根目录</option>
                                {pages.data?.map(page => (
                                  <option key={page.id} value={page.id}>
                                    {page.title}
                                  </option>
                                ))}
                              </PagePicker>
                            </label>
                          </>
                        )}
                        <Button
                          variant="primary"
                          disabled={frozen || (mode === 'append' ? !documentId : !title.trim()) || needsRefresh}
                          onClick={() => void prepare()}
                        >
                          {mode === 'append' ? '预览追加结果' : '预览原文合并'}
                        </Button>
                        <section
                          hidden={!legacyAgentEnabled}
                          style={legacyAgentEnabled ? undefined : { display: 'none' }}
                          className="border-0 border-t border-solid border-subtle pt-4"
                          aria-label="AI 整理建议"
                        >
                          <h3 className="mt-0 text-sm">AI 建议</h3>
                          <p className="text-xs leading-6 text-muted">
                            帮你梳理主题和结构。采用后还需预览确认，原文随整理页保留。
                          </p>
                          {suggestion ? (
                            <>
                              <p role="status" className="text-sm">
                                {aiRunning
                                  ? '正在生成整理建议…'
                                  : suggestion.status === 'completed'
                                    ? '建议已生成，等待你采用'
                                    : '本次未生成可采用的草稿，可重新尝试。'}
                              </p>
                              {suggestion.markdown ? <CaptureDocumentContent markdown={suggestion.markdown} /> : null}
                              <div className="mt-3 flex flex-wrap gap-2">
                                {suggestion.markdown ? (
                                  <Button disabled={busy} onClick={() => void adopt()}>
                                    采用建议并预览
                                  </Button>
                                ) : null}
                                {aiRunning ? (
                                  <Button
                                    disabled={busy}
                                    onClick={() => {
                                      setBusy(true);
                                      void api
                                        .cancel(suggestion.clientOperationId)
                                        .then(setSuggestion)
                                        .catch(fail)
                                        .finally(() => setBusy(false));
                                    }}
                                  >
                                    停止生成
                                  </Button>
                                ) : (
                                  <Button
                                    disabled={busy}
                                    variant="ghost"
                                    onClick={() => {
                                      setSuggestion(null);
                                      setAiSeed(null);
                                    }}
                                  >
                                    放弃此建议
                                  </Button>
                                )}
                                <span className="text-xs leading-6 text-muted">本次建议也保存在助手历史中。</span>
                              </div>
                            </>
                          ) : (
                            <Button
                              disabled={frozen || needsRefresh || !title.trim()}
                              onClick={() => void prepare(true)}
                            >
                              生成 AI 整理建议
                            </Button>
                          )}
                        </section>
                        <Button variant="ghost" disabled={frozen} onClick={() => setMode('overview')}>
                          返回整理方式
                        </Button>
                      </div>
                    )}
                    {pages.error ? (
                      <InlineNotice
                        tone="error"
                        className="mt-3"
                        action={<Button onClick={() => void pages.refetch()}>重试</Button>}
                      >
                        无法加载页面位置
                      </InlineNotice>
                    ) : null}
                  </>
                )}
              </div>
            ) : activeId ? (
              <div>
                <div className="mb-4 flex flex-wrap items-center gap-2">
                  <span className="text-xs text-muted">
                    {current.data ? captureStateLabels[current.data.organizationState] : '卡片详情'}
                  </span>
                  {personalAgentEnabled() && current.data && !current.data.trashedAt ? <Button size="sm" disabled={frozen} onClick={()=>setAgentOpen(true)}>在 Agent 中处理</Button> : null}
                  {current.data && !current.data.trashedAt ? (
                    <>
                      {nativeMobile && !inlineNavigation && (
                        <Button
                          hidden={!legacyAgentEnabled}
                          style={legacyAgentEnabled ? undefined : { display: 'none' }}
                          className="capture-agent-handoff"
                          size="sm"
                          disabled={frozen}
                          onClick={() => void handToAgent()}
                        >
                          <SparkleIcon size={18} aria-hidden="true" />
                          交给 Agent
                        </Button>
                      )}
                      <Button
                        size="sm"
                        disabled={frozen}
                        onClick={() => {
                          if (current.data?.organizationState === 'archived') {
                            void guard().then(ok => {
                              if (ok && current.data) void batch('restore', [current.data]);
                            });
                          } else void beginSingle();
                        }}
                      >
                        {current.data.organizationState === 'archived' ? '恢复' : '整理 / AI 建议'}
                      </Button>
                      {current.data.organizationState !== 'archived' ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={frozen}
                          onClick={() => {
                            void guard().then(ok => {
                              if (ok && current.data) void batch('archive', [current.data]);
                            });
                          }}
                        >
                          归档
                        </Button>
                      ) : null}
                    </>
                  ) : null}
                </div>
                <CaptureDetail
                  id={activeId}
                  workflowDisabled={frozen}
                  preserveScroll
                  registerDeparture={registerDeparture}
                  onBack={() => void closeDetail()}
                />
              </div>
            ) : (
              <div className="capture-organize-guide">
                <span className="capture-guide-icon">
                  <StackIcon size={26} aria-hidden="true" />
                </span>
                <p className="capture-workbench-eyebrow">整理空间</p>
                <h2>把收集变成知识</h2>
                <p>保留原始材料，让值得留下的想法有迹可循。</p>
                <ol>
                  <li>
                    <CardsIcon size={20} aria-hidden="true" />
                    <div>
                      <strong>选出材料</strong>
                      <span>点击卡片查看原文与备注，或勾选多张卡片。</span>
                    </div>
                  </li>
                  <li>
                    <ArrowRightIcon size={20} aria-hidden="true" />
                    <div>
                      <strong>选择整理方式</strong>
                      <span>关联已有页面、合并成新页，或暂时归档。</span>
                    </div>
                  </li>
                  <li>
                    <CheckCircleIcon size={20} aria-hidden="true" />
                    <div>
                      <strong>核对后再确认</strong>
                      <span>合并与 AI 建议先预览，确认后生成页面。</span>
                    </div>
                  </li>
                </ol>
              </div>
            )}
          </div>
        </aside>
        {agentOpen && current.data ? <ContextAgentSidebar capture={{id:current.data.id,title:current.data.displayTitle,revision:current.data.revision}} onClose={()=>setAgentOpen(false)} />:null}
      </div>
    </div>
  );
}
