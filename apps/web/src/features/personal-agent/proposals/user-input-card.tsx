import type { BackendComponents } from '@dontskb/api-client';
import { Button } from '@dontskb/ui/kit/button';
import { Textarea } from '@dontskb/ui/kit/textarea';
import { cn } from '@dontskb/ui/kit/cn';
import { Check, MessageCircleQuestionMark } from 'lucide-react';
import { useState } from 'react';

type Detail = BackendComponents['schemas']['AgentProposalDetail'];
type Proposal = Detail['proposal'];
type Answer = BackendComponents['schemas']['AgentUserInputAnswer'];
type Question = BackendComponents['schemas']['AgentUserInputQuestion'];

const STATUS_LABELS: Record<Proposal['status'], string> = {
  pending: '待你补充',
  applied: '已回复',
  rejected: '已取消',
  expired: '已过期',
  conflicted: '已冲突',
  executing: '处理中',
  unknown: '状态未知',
  cancelled: '已取消',
};

const STATUS_TONES: Record<Proposal['status'], string> = {
  pending: 'bg-kb-warning-tint text-kb-warning',
  applied: 'bg-kb-success-tint text-kb-success',
  rejected: 'bg-kb-subtle text-kb-fg-muted',
  expired: 'bg-kb-subtle text-kb-fg-muted',
  conflicted: 'bg-kb-warning-tint text-kb-warning',
  executing: 'bg-kb-tint text-kb-tint-fg',
  unknown: 'bg-kb-danger-tint text-kb-danger',
  cancelled: 'bg-kb-subtle text-kb-fg-muted',
};

function QuestionPromptHeader({ question, index, total }: { question: Question; index: number; total: number }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <p className="m-0 text-[13px] font-medium text-kb-fg">
        {total > 1 ? `${index + 1}. ` : ''}
        {question.prompt}
      </p>
      <div className="flex items-center gap-1.5 text-[11px] text-kb-fg-faint">
        {question.selectionMode === 'multiple' && <span>可多选</span>}
        {!question.required && <span>选填</span>}
      </div>
    </div>
  );
}

export function UserInputCard({
  proposal,
  detail,
  status,
  busy,
  onRespond,
  onReject,
  onVerify,
}: {
  proposal: Proposal;
  detail: Detail | null;
  status: Proposal['status'];
  busy: boolean;
  onRespond: (skipped: boolean, answers: Answer[]) => void;
  onReject: () => void;
  onVerify: () => void;
}) {
  const userInput = detail?.userInput ?? null;
  const response = userInput?.response ?? null;
  const [selections, setSelections] = useState<Record<string, string[]>>({});
  const [customTexts, setCustomTexts] = useState<Record<string, string>>({});
  const [validationError, setValidationError] = useState<string | null>(null);

  const headerTitle = userInput?.title ?? proposal.summary.replace(/^向用户确认：/, '');
  const interactive = status === 'pending' && !response && Boolean(userInput);

  function toggleOption(question: Question, optionId: string) {
    setValidationError(null);
    setSelections(prev => {
      const current = prev[question.id] ?? [];
      if (question.selectionMode === 'multiple') {
        const next = current.includes(optionId) ? current.filter(id => id !== optionId) : [...current, optionId];
        return { ...prev, [question.id]: next };
      }
      const next = current.includes(optionId) ? [] : [optionId];
      return { ...prev, [question.id]: next };
    });
  }

  function handleSubmit() {
    if (!userInput) return;
    const questions = userInput.questions;
    const builtAnswers: Answer[] = [];
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i]!;
      const selectedOptionIds = selections[q.id] ?? [];
      const customText = (customTexts[q.id] ?? '').trim();
      if (q.required && selectedOptionIds.length === 0 && !customText) {
        setValidationError(
          questions.length > 1
            ? `请先完成第 ${i + 1} 题，或点击“跳过，由助手决定”。`
            : '请先选择一项或输入补充说明，或点击“跳过，由助手决定”。',
        );
        return;
      }
      if (selectedOptionIds.length > 0 || customText) {
        builtAnswers.push({
          questionId: q.id,
          selectedOptionIds,
          customText: customText || null,
        });
      }
    }
    setValidationError(null);
    onRespond(false, builtAnswers);
  }

  return (
    <>
      <header className="flex flex-wrap items-center gap-2 border-b border-kb-line bg-kb-sidebar px-3.5 py-2.5 text-[13px]">
        <MessageCircleQuestionMark aria-hidden className="size-4 shrink-0 text-kb-primary" />
        <h3 className="m-0 min-w-0 flex-1 break-words text-[13px] font-semibold text-kb-fg">{headerTitle}</h3>
        <span
          role="status"
          className={`rounded-kb-menu-item px-2 py-0.5 text-[11px] font-medium no-underline ${STATUS_TONES[status]}`}
        >
          {STATUS_LABELS[status]}
        </span>
      </header>

      <div className="space-y-3.5 p-3.5 text-[13px] leading-relaxed">
        {!detail && <p className="m-0 text-xs text-kb-fg-muted">正在读取确认问题…</p>}

        {userInput?.context && (
          <p className="m-0 whitespace-pre-wrap text-xs text-kb-fg-muted">{userInput.context}</p>
        )}

        {response && (
          <div className="space-y-2 rounded-kb-control border border-kb-line bg-kb-paper p-3 text-xs">
            {response.skipped ? (
              <p className="m-0 text-kb-fg-muted">已跳过确认，交由助手结合上下文自行决定。</p>
            ) : (
              <dl className="m-0 space-y-2">
                {userInput?.questions.map(q => {
                  const ans = response.answers.find(item => item.questionId === q.id);
                  const chosenLabels = (ans?.selectedOptionIds ?? []).map(
                    optId => q.options.find(opt => opt.id === optId)?.label ?? optId,
                  );
                  const text = ans?.customText?.trim();
                  return (
                    <div key={q.id} className="space-y-0.5">
                      <dt className="font-medium text-kb-fg-muted">{q.prompt}</dt>
                      <dd className="m-0 text-kb-fg">
                        {chosenLabels.length > 0 && <span>{chosenLabels.join('、')}</span>}
                        {chosenLabels.length > 0 && text && <span> · </span>}
                        {text && <span>{text}</span>}
                        {chosenLabels.length === 0 && !text && <span className="text-kb-fg-faint">未作答</span>}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            )}
          </div>
        )}

        {interactive && userInput && (
          <div className="space-y-4">
            {userInput.questions.map((question, qIndex) => {
              const selected = selections[question.id] ?? [];
              const isMulti = question.selectionMode === 'multiple';
              return (
                <fieldset key={question.id} className="m-0 space-y-2 border-0 p-0">
                  <legend className="sr-only">{question.prompt}</legend>
                  <QuestionPromptHeader
                    question={question}
                    index={qIndex}
                    total={userInput.questions.length}
                  />
                  {question.options.length > 0 && (
                    <div
                      role={isMulti ? 'group' : 'radiogroup'}
                      aria-label={question.prompt}
                      className="grid gap-1.5"
                    >
                      {question.options.map(option => {
                        const checked = selected.includes(option.id);
                        return (
                          <button
                            key={option.id}
                            type="button"
                            role={isMulti ? 'checkbox' : 'radio'}
                            aria-checked={checked}
                            disabled={busy}
                            onClick={() => toggleOption(question, option.id)}
                            className={cn(
                              'flex w-full cursor-pointer items-start gap-2.5 rounded-kb-control border px-3 py-2 text-left transition-colors duration-(--kb-dur-fast) disabled:cursor-not-allowed disabled:opacity-60',
                              checked
                                ? 'border-kb-primary bg-kb-tint/50 text-kb-fg'
                                : 'border-kb-line bg-kb-paper text-kb-fg hover:bg-kb-subtle/60',
                            )}
                          >
                            <span
                              aria-hidden
                              className={cn(
                                'mt-0.5 flex size-4 shrink-0 items-center justify-center border',
                                isMulti ? 'rounded-[4px]' : 'rounded-full',
                                checked
                                  ? 'border-kb-primary bg-kb-primary text-white'
                                  : 'border-kb-fg-faint/50 bg-transparent',
                              )}
                            >
                              {checked && <Check className="size-3 stroke-[2.5]" />}
                            </span>
                            <span className="min-w-0 flex-1 space-y-0.5">
                              <span className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[13px] font-medium">{option.label}</span>
                                {option.recommended && (
                                  <span className="rounded-kb-menu-item bg-kb-tint px-1.5 py-0.5 text-[10px] font-medium text-kb-tint-fg">
                                    推荐
                                  </span>
                                )}
                              </span>
                              {option.description && (
                                <span className="block text-xs text-kb-fg-muted">{option.description}</span>
                              )}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {question.allowCustomInput && (
                    <Textarea
                      aria-label={`${question.prompt} 补充说明`}
                      placeholder={question.customInputPlaceholder ?? '如有其他要求或补充信息，可在此输入…'}
                      rows={question.options.length === 0 ? 2 : 1}
                      maxLength={1000}
                      disabled={busy}
                      value={customTexts[question.id] ?? ''}
                      onChange={event => {
                        const value = event.target.value;
                        setValidationError(null);
                        setCustomTexts(prev => ({ ...prev, [question.id]: value }));
                      }}
                      className="min-h-9 resize-y bg-kb-paper text-[13px]"
                    />
                  )}
                </fieldset>
              );
            })}
          </div>
        )}

        {validationError && (
          <p role="alert" className="m-0 text-xs text-kb-danger">
            {validationError}
          </p>
        )}

        {interactive && (
          <footer className="flex flex-wrap items-center gap-2 pt-1">
            <Button size="sm" disabled={busy} onClick={handleSubmit}>
              提交回复并继续
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => {
                setValidationError(null);
                onRespond(true, []);
              }}
            >
              跳过，由助手决定
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={onReject}>
              取消任务
            </Button>
          </footer>
        )}

        {status === 'unknown' && (
          <footer className="flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={busy} onClick={onVerify}>
              核实结果
            </Button>
          </footer>
        )}
      </div>
    </>
  );
}
