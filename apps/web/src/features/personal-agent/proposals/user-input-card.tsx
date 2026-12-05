import type { BackendComponents } from '@dontskb/api-client';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { ArrowLeft, ArrowRight, Check, PenLine, Plus } from 'lucide-react';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { Confirmation } from '../cuelark/confirmation';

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
  rejected: 'bg-kb-well text-kb-ink-2',
  expired: 'bg-kb-well text-kb-ink-2',
  conflicted: 'bg-kb-warning-tint text-kb-warning',
  executing: 'bg-kb-accent-soft text-kb-accent-fg',
  unknown: 'bg-kb-danger-tint text-kb-danger',
  cancelled: 'bg-kb-well text-kb-ink-2',
};

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.isContentEditable;
}

function QuestionPromptHeader({ question, index, total }: { question: Question; index: number; total: number }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <p className="m-0 text-[13.5px] font-medium leading-snug text-kb-fg">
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
  const questions = userInput?.questions ?? [];
  const [selections, setSelections] = useState<Record<string, string[]>>({});
  const [customTexts, setCustomTexts] = useState<Record<string, string>>({});
  const [expandedCustomIds, setExpandedCustomIds] = useState<Record<string, boolean>>({});
  const [focusedCustomId, setFocusedCustomId] = useState<string | null>(null);
  const customInputRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const pendingFocusQuestionId = useRef<string | null>(null);
  const [activeStep, setActiveStep] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    setActiveStep(0);
    setShowAll(false);
    setExpandedCustomIds({});
    setValidationError(null);
  }, [proposal.id]);

  useEffect(() => {
    const targetId = pendingFocusQuestionId.current;
    if (!targetId) return;
    const node = customInputRefs.current[targetId];
    if (node) {
      pendingFocusQuestionId.current = null;
      node.focus({ preventScroll: true });
    }
  }, [expandedCustomIds]);

  const safeStep = questions.length > 0 ? Math.min(activeStep, questions.length - 1) : 0;
  const isMultiQuestion = questions.length > 1;
  const isStepMode = isMultiQuestion && !showAll;
  const headerTitle = userInput?.title ?? proposal.summary.replace(/^向用户确认：/, '');
  const interactive = status === 'pending' && !response && Boolean(userInput);

  function isQuestionAnswered(question: Question): boolean {
    return (selections[question.id]?.length ?? 0) > 0 || Boolean((customTexts[question.id] ?? '').trim());
  }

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

  function handleNextStep() {
    const current = questions[safeStep];
    if (!current) return;
    if (current.required && !isQuestionAnswered(current)) {
      setValidationError(`请先完成第 ${safeStep + 1} 题，或点击“跳过，由助手决定”。`);
      return;
    }
    setValidationError(null);
    setActiveStep(Math.min(questions.length - 1, safeStep + 1));
  }

  function handlePrevStep() {
    setValidationError(null);
    setActiveStep(Math.max(0, safeStep - 1));
  }

  function handleSubmit() {
    if (!userInput) return;
    const builtAnswers: Answer[] = [];
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i]!;
      const selectedOptionIds = selections[q.id] ?? [];
      const customText = (customTexts[q.id] ?? '').trim();
      if (q.required && selectedOptionIds.length === 0 && !customText) {
        if (isStepMode) setActiveStep(i);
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

  function handleCardKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!interactive || busy || questions.length === 0) return;
    if (isImeComposing(event)) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (isEditableElement(event.target)) return;

    if (/^[1-9]$/.test(event.key)) {
      const optionIndex = Number(event.key) - 1;
      let targetQuestion: Question | undefined;
      if (isStepMode || questions.length === 1) {
        targetQuestion = questions[safeStep];
      } else if (event.target instanceof HTMLElement) {
        const fieldset = event.target.closest<HTMLElement>('[data-question-id]');
        const qId = fieldset?.dataset.questionId;
        targetQuestion = questions.find(q => q.id === qId) ?? questions[0];
      } else {
        targetQuestion = questions[0];
      }
      const option = targetQuestion?.options[optionIndex];
      if (targetQuestion && option) {
        event.preventDefault();
        toggleOption(targetQuestion, option.id);
      }
      return;
    }

    if (event.key === 'Enter' && !event.shiftKey) {
      if (event.target instanceof HTMLElement && event.target.closest('button:not([data-ask-option])')) {
        return;
      }
      event.preventDefault();
      if (isStepMode && safeStep < questions.length - 1) {
        handleNextStep();
      } else {
        handleSubmit();
      }
    }
  }

  const displayedQuestions =
    isStepMode && questions[safeStep]
      ? [{ question: questions[safeStep]!, index: safeStep }]
      : questions.map((question, index) => ({ question, index }));
  const showShortcutHints = isStepMode || questions.length === 1;
  const isFinalStep = !isStepMode || safeStep === questions.length - 1;

  if (response) {
    return (
      <div
        tabIndex={-1}
        data-slot="ask-card"
        className="w-full max-w-[580px] rounded-[14px] border-[0.5px] border-kb-hairline bg-kb-well/35 px-4 py-3 text-xs outline-none"
      >
        <div className="flex flex-wrap items-center gap-2">
          <Check aria-hidden className="size-3.5 shrink-0 text-kb-success" />
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-kb-ink">{headerTitle}</span>
          <span
            role="status"
            className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium no-underline ${STATUS_TONES[status]}`}
          >
            {STATUS_LABELS[status]}
          </span>
        </div>
        {response.skipped ? (
          <p className="m-0 mt-2 border-t-[0.5px] border-kb-hairline/60 pt-2 pl-5.5 text-kb-ink-2">
            已跳过确认，交由助手结合上下文自行决定。
          </p>
        ) : (
          <dl className="m-0 mt-2 space-y-1.5 border-t-[0.5px] border-kb-hairline/60 pt-2 pl-5.5">
            {questions.map(q => {
              const ans = response.answers.find(item => item.questionId === q.id);
              const chosenLabels = (ans?.selectedOptionIds ?? []).map(
                optId => q.options.find(opt => opt.id === optId)?.label ?? optId,
              );
              const text = ans?.customText?.trim();
              const cleanedPrompt = q.prompt.replace(/[：:]\s*$/, '');
              return (
                <div key={q.id} className="grid min-w-0 grid-cols-1 gap-1 leading-5">
                  <dt className="min-w-0 break-words text-[11.5px] text-kb-ink-2">{cleanedPrompt}</dt>
                  <dd className="m-0 flex flex-wrap items-center gap-1.5 text-xs font-medium text-kb-ink">
                    {chosenLabels.map(label => (
                      <span
                        key={label}
                        className="inline-flex items-center rounded-md bg-kb-well px-2 py-0.5 text-xs font-medium text-kb-ink"
                      >
                        {label}
                      </span>
                    ))}
                    {text && <span className="break-words text-kb-ink">{text}</span>}
                    {chosenLabels.length === 0 && !text && <span className="font-normal text-kb-ink-3">未作答</span>}
                  </dd>
                </div>
              );
            })}
          </dl>
        )}
      </div>
    );
  }

  return (
    <Confirmation
      title={headerTitle}
      tabIndex={-1}
      data-slot="ask-card"
      onKeyDown={handleCardKeyDown}
      className="w-full max-w-[580px] outline-none"
      indicator={
        <div className="flex flex-wrap items-center justify-end gap-2">
          {' '}
          {status === 'pending' ? (
            <span role="status" className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-kb-amber">
              <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-kb-amber" />
              需要你的确认
            </span>
          ) : (
            <span
              role="status"
              className={`rounded-full px-2 py-0.5 text-[11px] font-medium no-underline ${STATUS_TONES[status]}`}
            >
              {STATUS_LABELS[status]}
            </span>
          )}
          {interactive && isMultiQuestion && (
            <div className="flex items-center gap-1.5">
              {isStepMode && (
                <span
                  data-slot="ask-step-indicator"
                  className="kb-tabular rounded-full bg-kb-well px-2.5 py-0.5 text-[11px] font-medium text-kb-ink-2"
                >
                  第 {safeStep + 1} / {questions.length} 题
                </span>
              )}
              <button
                type="button"
                aria-expanded={showAll}
                onClick={() => {
                  setValidationError(null);
                  setShowAll(value => !value);
                }}
                className="cursor-pointer rounded-full border-0 bg-transparent px-2.5 py-0.5 text-[11px] font-medium text-kb-ink-2 transition-colors hover:bg-kb-well hover:text-kb-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-ring pointer-coarse:min-h-9"
              >
                {showAll ? '逐题作答' : '展开全部'}
              </button>
            </div>
          )}
        </div>
      }
    >
      <div className="space-y-3 text-sm leading-relaxed">
        {!detail && (
          <div role="status" aria-label="正在读取确认问题" className="space-y-2 py-1">
            <Skeleton className="h-9 w-full rounded-full bg-kb-well" />
            <Skeleton className="h-9 w-full rounded-full bg-kb-well" />
            <Skeleton className="h-9 w-3/4 rounded-full bg-kb-well" />
            <span className="sr-only">正在读取确认问题…</span>
          </div>
        )}

        {userInput?.context && (
          <p className="m-0 whitespace-pre-wrap text-xs leading-5 text-kb-fg-muted">{userInput.context}</p>
        )}

        {interactive && userInput && (
          <div className="space-y-3">
            {isStepMode && (
              <nav aria-label="问题进度" className="flex items-center gap-1.5">
                {questions.map((question, index) => {
                  const current = index === safeStep;
                  const answered = isQuestionAnswered(question);
                  return (
                    <button
                      key={question.id}
                      type="button"
                      aria-label={`第 ${index + 1} 题`}
                      aria-current={current ? 'step' : undefined}
                      onClick={() => {
                        setValidationError(null);
                        setActiveStep(index);
                      }}
                      className={cn(
                        'h-1.5 cursor-pointer rounded-full border-0 p-0 transition-all duration-(--kb-dur-fast) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-ring pointer-coarse:min-h-6',
                        current
                          ? 'w-6 bg-kb-amber'
                          : answered
                            ? 'w-3 bg-kb-success/75 hover:bg-kb-success'
                            : 'w-3 bg-kb-hairline hover:bg-kb-ink-3',
                      )}
                    />
                  );
                })}
              </nav>
            )}

            <div className={cn('space-y-3', showAll && isMultiQuestion && 'divide-y-[0.5px] divide-kb-hairline')}>
              {displayedQuestions.map(({ question, index: qIndex }) => {
                const selected = selections[question.id] ?? [];
                const isMulti = question.selectionMode === 'multiple';
                const customValue = customTexts[question.id] ?? '';
                const hasCustomValue = Boolean(customValue.trim());
                const customFocused = focusedCustomId === question.id;
                const customExpanded =
                  question.options.length === 0 || Boolean(expandedCustomIds[question.id]) || hasCustomValue;
                const lineCount = customValue ? customValue.split('\n').length : 1;
                const customRows =
                  question.options.length === 0
                    ? Math.min(3, Math.max(2, lineCount))
                    : customFocused || lineCount > 1
                      ? Math.min(3, Math.max(1, lineCount))
                      : 1;

                return (
                  <fieldset
                    key={question.id}
                    data-question-id={question.id}
                    className={cn('m-0 space-y-2 border-0 p-0', showAll && qIndex > 0 && 'pt-3')}
                  >
                    <legend className="sr-only">{question.prompt}</legend>
                    <QuestionPromptHeader question={question} index={qIndex} total={questions.length} />

                    <div
                      role={question.options.length > 0 && !isMulti ? 'radiogroup' : undefined}
                      aria-label={question.options.length > 0 && !isMulti ? question.prompt : undefined}
                      className="divide-y-[0.5px] divide-kb-hairline overflow-hidden rounded-[12px] bg-kb-well/40"
                    >
                      {question.options.map((option, optIndex) => {
                        const checked = selected.includes(option.id);
                        return (
                          <button
                            key={option.id}
                            type="button"
                            data-ask-option="true"
                            role={isMulti ? 'checkbox' : 'radio'}
                            aria-checked={checked}
                            disabled={busy}
                            onClick={() => toggleOption(question, option.id)}
                            className={cn(
                              'flex w-full cursor-pointer items-start gap-2.5 border-0 px-3.5 py-2.5 text-left transition-colors duration-(--kb-dur-fast) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-kb-ring disabled:cursor-not-allowed disabled:opacity-60 pointer-coarse:min-h-11',
                              checked ? 'bg-kb-well text-kb-ink' : 'bg-transparent text-kb-ink hover:bg-kb-well/55',
                            )}
                          >
                            <span
                              aria-hidden
                              className={cn(
                                'mt-0.5 flex size-4 shrink-0 items-center justify-center border transition-colors',
                                isMulti ? 'rounded-kb-track' : 'rounded-full',
                                checked
                                  ? 'border-kb-ink bg-kb-ink text-kb-on-primary'
                                  : 'border-kb-ink-3/50 bg-transparent',
                              )}
                            >
                              {checked && <Check className="size-3 stroke-[2.5]" />}
                            </span>
                            <span className="min-w-0 flex-1 space-y-0.5">
                              <span className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[13px] font-medium">{option.label}</span>
                                {option.recommended && (
                                  <span className="rounded-full bg-kb-accent-soft px-2 py-0.5 text-[10px] font-medium text-kb-accent-fg">
                                    推荐
                                  </span>
                                )}
                              </span>
                              {option.description && (
                                <span className="block text-xs text-kb-ink-2">{option.description}</span>
                              )}
                            </span>
                            {showShortcutHints && optIndex < 9 && (
                              <kbd
                                aria-hidden
                                className={cn(
                                  'mt-0.5 hidden shrink-0 rounded-kb-ribbon border-0 px-1.5 py-0.5 font-mono text-[10.5px] leading-none sm:inline-flex',
                                  checked ? 'kb-glass-chrome text-kb-ink' : 'bg-kb-well text-kb-ink-3',
                                )}
                              >
                                {optIndex + 1}
                              </kbd>
                            )}
                          </button>
                        );
                      })}

                      {question.allowCustomInput && (
                        <div
                          data-slot="ask-custom-input-row"
                          className={cn(
                            'transition-colors duration-(--kb-dur-fast)',
                            customFocused || hasCustomValue ? 'bg-kb-well/75' : 'bg-transparent',
                          )}
                        >
                          {customExpanded ? (
                            <div className="flex min-h-9 items-start gap-2.5 px-3.5 py-2.5">
                              <span
                                aria-hidden
                                className={cn(
                                  'mt-1 flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors',
                                  hasCustomValue
                                    ? 'border-kb-ink bg-kb-ink text-kb-on-primary'
                                    : 'border-transparent text-kb-ink-3',
                                )}
                              >
                                {hasCustomValue ? (
                                  <Check className="size-3 stroke-[2.5]" />
                                ) : (
                                  <PenLine className="size-3.5" />
                                )}
                              </span>
                              <textarea
                                ref={node => {
                                  customInputRefs.current[question.id] = node;
                                }}
                                aria-label={`${question.prompt} 补充说明`}
                                placeholder={question.customInputPlaceholder ?? '其他要求或补充说明…'}
                                rows={customRows}
                                maxLength={1000}
                                disabled={busy}
                                value={customValue}
                                onFocus={() => setFocusedCustomId(question.id)}
                                onBlur={event => {
                                  setFocusedCustomId(current => (current === question.id ? null : current));
                                  if (question.options.length > 0 && !event.target.value.trim()) {
                                    setExpandedCustomIds(prev => ({ ...prev, [question.id]: false }));
                                  }
                                }}
                                onChange={event => {
                                  const value = event.target.value;
                                  setValidationError(null);
                                  setCustomTexts(prev => ({ ...prev, [question.id]: value }));
                                }}
                                className="m-0 min-h-6 max-h-24 w-full min-w-0 flex-1 resize-none border-0 bg-transparent py-0.5 text-[13px] leading-5 text-kb-fg placeholder:text-kb-fg-faint focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                              />
                            </div>
                          ) : (
                            <button
                              type="button"
                              data-slot="ask-custom-trigger"
                              disabled={busy}
                              onClick={() => {
                                pendingFocusQuestionId.current = question.id;
                                setExpandedCustomIds(prev => ({ ...prev, [question.id]: true }));
                              }}
                              className="flex min-h-9 w-full cursor-pointer items-center gap-2.5 border-0 bg-transparent px-2.5 py-2 text-left text-[12.5px] text-kb-fg-muted transition-colors hover:bg-kb-hover hover:text-kb-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-kb-ring disabled:cursor-not-allowed disabled:opacity-60 pointer-coarse:min-h-11"
                            >
                              <Plus aria-hidden className="size-3.5 shrink-0 text-kb-fg-faint" />
                              <span>补充其他说明…</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </fieldset>
                );
              })}
            </div>
          </div>
        )}

        {validationError && (
          <p role="alert" className="m-0 text-xs text-kb-danger">
            {validationError}
          </p>
        )}

        {status === 'unknown' && (
          <footer className="flex flex-wrap items-center justify-end gap-2 border-t-[0.5px] border-kb-hairline pt-2.5">
            <Button size="sm" variant="primary" disabled={busy} onClick={onVerify}>
              核实结果
            </Button>
          </footer>
        )}
      </div>

      {interactive && (
        <footer className="flex flex-col-reverse gap-2 border-t-[0.5px] border-kb-hairline pt-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-1">
            <Button
              size="sm"
              variant="ghost"
              className="text-kb-fg-muted hover:text-kb-fg"
              disabled={busy}
              onClick={() => {
                setValidationError(null);
                onRespond(true, []);
              }}
            >
              跳过，由助手决定
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="text-kb-fg-muted hover:text-kb-danger"
              disabled={busy}
              onClick={onReject}
            >
              取消任务
            </Button>
          </div>
          <div className="flex items-center justify-end gap-1.5">
            {isStepMode && safeStep > 0 && (
              <Button size="sm" variant="secondary" disabled={busy} onClick={handlePrevStep}>
                <ArrowLeft aria-hidden className="size-3.5" />
                上一题
              </Button>
            )}
            {isFinalStep ? (
              <Button size="sm" variant="primary" disabled={busy} onClick={handleSubmit}>
                提交回复并继续
              </Button>
            ) : (
              <Button size="sm" variant="primary" disabled={busy} onClick={handleNextStep}>
                下一题
                <ArrowRight aria-hidden className="size-3.5" />
              </Button>
            )}
          </div>
        </footer>
      )}
    </Confirmation>
  );
}
