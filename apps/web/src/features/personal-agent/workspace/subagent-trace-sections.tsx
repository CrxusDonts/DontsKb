import { cn } from '@dontskb/ui/kit/cn';
import { AlertCircle, ArrowUpRight, Ban, ChevronRight, Clock, FileText } from 'lucide-react';
import { Button } from '../cuelark/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../cuelark/collapsible';
import { Reasoning } from '../cuelark/reasoning';
import { Tool, type ToolStatus } from '../cuelark/tool';
import {
  type AgentDelegatedTask,
  type AgentDelegatedTaskDetail,
  type AgentDelegatedTaskMaterial,
  type AgentDelegatedTaskStep,
  buildAdjustDelegatedPrompt,
  buildRetryDelegatedPrompt,
  delegatedErrorBannerTitle,
} from '../messages/delegated-task-meta';

function parseStepInput(raw?: string | null): unknown {
  if (!raw?.trim()) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

function mapToolStatus(status: AgentDelegatedTaskStep['status']): ToolStatus {
  if (status === 'running') return 'running';
  if (status === 'completed') return 'success';
  return 'error';
}

export function SubagentTraceList({
  steps,
  materials,
  onOpenMaterial,
}: {
  steps: AgentDelegatedTaskStep[];
  materials: AgentDelegatedTaskMaterial[];
  onOpenMaterial?: ((material: AgentDelegatedTaskMaterial) => void) | undefined;
}) {
  if (!steps.length) {
    return (
      <p className="m-0 rounded-kb-tile border-[0.5px] border-dashed border-kb-hairline px-3.5 py-2.5 text-xs text-kb-ink-2">
        暂无已记录的执行步骤。
      </p>
    );
  }

  return (
    <div
      aria-label="执行轨迹步骤"
      className="ms-1.5 grid min-w-0 grid-cols-1 gap-2 border-s-[0.5px] border-dashed border-kb-hairline ps-3.5"
    >
      {steps.map(step => {
        const durationSeconds = step.durationMs != null ? step.durationMs / 1000 : undefined;

        if (step.kind === 'thinking') {
          return (
            <div
              key={step.id || `step-${step.stepNo}`}
              className="kb-reading-sheet min-w-0 overflow-hidden rounded-kb-tile px-3.5 py-2.5"
            >
              <Reasoning
                streaming={step.status === 'running'}
                {...(step.durationMs != null ? { duration: Math.max(1, Math.round(step.durationMs / 1000)) } : {})}
                label={step.title || '思考摘要'}
              >
                <p className="m-0 min-w-0 whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-xs leading-relaxed text-kb-fg-muted">
                  {step.detailSummary?.trim() || step.outputPreview?.trim() || step.title}
                </p>
              </Reasoning>
            </div>
          );
        }

        if (step.kind === 'error') {
          const detailText = step.detailSummary?.trim();
          const outputText = step.outputPreview?.trim();
          return (
            <Tool
              key={step.id || `step-${step.stepNo}`}
              name={step.title || '执行异常'}
              status="error"
              duration={durationSeconds}
              output={outputText || undefined}
              defaultOpen
            >
              {detailText && (
                <p className="m-0 min-w-0 break-words [overflow-wrap:anywhere] text-xs leading-relaxed text-kb-fg-muted">
                  {detailText}
                </p>
              )}
            </Tool>
          );
        }

        const matchedMaterial = step.materialId
          ? (materials.find(item => item.id === step.materialId) ?? {
              id: step.materialId,
              title: step.detailSummary?.trim() || '冻结材料',
              revision: 1,
            })
          : null;

        const toolLabel = step.detailSummary?.trim() ? `${step.title} · ${step.detailSummary.trim()}` : step.title;

        return (
          <Tool
            key={step.id || `step-${step.stepNo}`}
            name={toolLabel}
            description={step.detailSummary ?? undefined}
            status={mapToolStatus(step.status)}
            duration={durationSeconds}
            input={parseStepInput(step.inputJson)}
            output={step.outputPreview?.trim() ? step.outputPreview : undefined}
            defaultOpen={step.status === 'failed' || step.status === 'cancelled' || step.status === 'running'}
          >
            {matchedMaterial && onOpenMaterial && (
              <div className="flex items-center justify-end">
                <Button
                  size="xs"
                  variant="ghost"
                  className="pointer-coarse:min-h-11"
                  onClick={() => onOpenMaterial(matchedMaterial)}
                >
                  <FileText aria-hidden />
                  预览冻结材料
                  <ArrowUpRight aria-hidden />
                </Button>
              </div>
            )}
          </Tool>
        );
      })}
    </div>
  );
}

export function SubagentDiagnosticBanner({
  task,
  detail,
  failed,
  cancelled,
  materialsCount,
  onPrefillPrompt,
}: {
  task: AgentDelegatedTask;
  detail: AgentDelegatedTaskDetail | null;
  failed: boolean;
  cancelled: boolean;
  materialsCount: number;
  onPrefillPrompt?: ((prompt: string, mode: 'retry' | 'adjust' | 'followup') => void) | undefined;
}) {
  return (
    <section
      aria-label={failed ? '失败诊断' : '取消说明'}
      role={failed ? 'alert' : 'status'}
      className={cn(
        'min-w-0 rounded-kb-panel border-[0.5px] p-4',
        failed
          ? 'border-kb-danger/25 bg-kb-danger-tint/70 text-kb-ink'
          : 'border-kb-hairline bg-kb-well/75 text-kb-ink',
      )}
    >
      <div className="flex min-w-0 items-start gap-2">
        {failed ? (
          task.errorCode === 'timeout' ? (
            <Clock aria-hidden className="mt-0.5 size-4 shrink-0 text-kb-danger" />
          ) : (
            <AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0 text-kb-danger" />
          )
        ) : (
          <Ban aria-hidden className="mt-0.5 size-4 shrink-0 text-kb-fg-muted" />
        )}
        <div className="min-w-0 flex-1">
          <h4
            className={cn(
              'm-0 break-words [overflow-wrap:anywhere] text-[13.5px] font-semibold',
              failed ? 'text-kb-danger' : 'text-kb-fg',
            )}
          >
            {delegatedErrorBannerTitle(task)}
          </h4>
          <p className="m-0 mt-1.5 break-words [overflow-wrap:anywhere] text-xs leading-6 text-kb-fg-muted">
            {task.errorMessage?.trim() ||
              (cancelled
                ? '已停止该子任务，其余并行子任务与主任务不受影响。'
                : '子任务执行未完成，可检查下方步骤后重新委派。')}
            {materialsCount > 0 && ` 前期读取的 ${materialsCount} 份材料已冻结保留，重跑可直接复用。`}
          </p>
        </div>
      </div>

      {onPrefillPrompt && (
        <div className="mt-3.5 flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="primary"
            className="pointer-coarse:min-h-11"
            onClick={() => onPrefillPrompt(buildRetryDelegatedPrompt(task), 'retry')}
          >
            带此目标重新委派
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="pointer-coarse:min-h-11"
            onClick={() => onPrefillPrompt(buildAdjustDelegatedPrompt(task), 'adjust')}
          >
            调整要求后重跑
          </Button>
        </div>
      )}

      {(detail?.errorDiagnostic || task.errorCode) && (
        <Collapsible
          defaultOpen={false}
          className={cn('mt-3 min-w-0 border-t pt-2.5', failed ? 'border-kb-danger/15' : 'border-kb-line/70')}
        >
          <CollapsibleTrigger
            className={cn(
              'group/diag flex min-h-7 w-full min-w-0 cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-left font-mono text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-kb-accent pointer-coarse:min-h-11',
              failed ? 'text-kb-danger/85' : 'text-kb-fg-muted',
            )}
          >
            <ChevronRight
              aria-hidden
              className="size-3 shrink-0 transition-transform duration-150 group-data-[state=open]/diag:rotate-90"
            />
            <span className="min-w-0 truncate">
              技术诊断
              {task.errorCode ? ` · errorCode: ${task.errorCode}` : ''}
            </span>
          </CollapsibleTrigger>
          <CollapsibleContent className="min-w-0">
            <pre className="m-0 mt-2 max-h-40 min-w-0 max-w-full overflow-auto rounded-kb-tile border-[0.5px] border-kb-hairline bg-kb-reading-surface p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-all text-kb-ink-2">
              {detail?.errorDiagnostic?.trim() || `errorCode=${task.errorCode ?? 'unknown'}`}
            </pre>
          </CollapsibleContent>
        </Collapsible>
      )}
    </section>
  );
}

export function SubagentMaterialsSection({
  materials,
  failedOrCancelled,
  onOpenMaterial,
}: {
  materials: AgentDelegatedTaskMaterial[];
  failedOrCancelled: boolean;
  onOpenMaterial?: ((material: AgentDelegatedTaskMaterial) => void) | undefined;
}) {
  if (materials.length === 0) return null;

  return (
    <section
      aria-label="已冻结材料"
      className="grid min-w-0 grid-cols-1 gap-2 border-t-[0.5px] border-kb-hairline pt-3.5"
    >
      <h4 className="m-0 text-xs font-medium text-kb-ink-2">
        {failedOrCancelled ? '已保留的冻结材料' : '已冻结材料'}（{materials.length}）
      </h4>
      <div className="flex min-w-0 flex-wrap gap-2">
        {materials.map(material => (
          <button
            key={material.id}
            type="button"
            onClick={() => onOpenMaterial?.(material)}
            disabled={!onOpenMaterial}
            className={cn(
              'kb-glass-chrome inline-flex min-h-8 min-w-0 max-w-full items-center gap-1.5 rounded-full px-3 py-1.5 text-left text-xs text-kb-ink transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-amber pointer-coarse:min-h-11',
              onOpenMaterial ? 'cursor-pointer hover:bg-kb-well/70' : 'cursor-default',
            )}
          >
            <FileText aria-hidden className="size-3.5 shrink-0 text-kb-ink-2" />
            <span className="min-w-0 max-w-48 truncate font-medium">{material.title}</span>
            <span className="kb-tabular shrink-0 font-mono text-[11px] text-kb-ink-3">r{material.revision}</span>
            {onOpenMaterial && <ArrowUpRight aria-hidden className="size-3 shrink-0 text-kb-ink-3" />}
          </button>
        ))}
      </div>
      {onOpenMaterial && <p className="m-0 text-[11px] text-kb-ink-3">点击跳转至「文件」预览原文</p>}
    </section>
  );
}
