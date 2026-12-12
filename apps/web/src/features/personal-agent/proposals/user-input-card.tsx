import type { BackendComponents } from '@dontskb/api-client';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Button } from '@dontskb/ui/kit/button';
import { cn } from '@dontskb/ui/kit/cn';
import { Skeleton } from '@dontskb/ui/kit/skeleton';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { Confirmation } from '../cuelark/confirmation';
import {
  USER_INPUT_STATUS_LABELS,
  USER_INPUT_STATUS_TONES,
  UserInputQuestionField,
  UserInputRespondedSummary,
} from './user-input-question-field';

type Detail = BackendComponents['schemas']['AgentProposalDetail'];
type Proposal = Detail['proposal'];
type Answer = BackendComponents['schemas']['AgentUserInputAnswer'];
type Question = BackendComponents['schemas']['AgentUserInputQuestion'];

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.isContentEditable;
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
      <UserInputRespondedSummary headerTitle={headerTitle} status={status} response={response} questions={questions} />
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
              className={`rounded-full px-2 py-0.5 text-[11px] font-medium no-underline ${USER_INPUT_STATUS_TONES[status]}`}
            >
              {USER_INPUT_STATUS_LABELS[status]}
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
                        'h-1.5 cursor-pointer rounded-full border-0 p-0 transition-colors duration-(--kb-dur-fast) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-ring pointer-coarse:min-h-6',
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
                const customValue = customTexts[question.id] ?? '';
                const hasCustomValue = Boolean(customValue.trim());
                return (
                  <UserInputQuestionField
                    key={question.id}
                    question={question}
                    qIndex={qIndex}
                    totalQuestions={questions.length}
                    showAll={showAll}
                    selected={selections[question.id] ?? []}
                    customValue={customValue}
                    customFocused={focusedCustomId === question.id}
                    customExpanded={
                      question.options.length === 0 || Boolean(expandedCustomIds[question.id]) || hasCustomValue
                    }
                    showShortcutHints={showShortcutHints}
                    busy={busy}
                    customInputRefs={customInputRefs}
                    onToggleOption={toggleOption}
                    onCustomFocus={setFocusedCustomId}
                    onCustomBlur={(q, val) => {
                      setFocusedCustomId(current => (current === q.id ? null : current));
                      if (q.options.length > 0 && !val.trim()) {
                        setExpandedCustomIds(prev => ({ ...prev, [q.id]: false }));
                      }
                    }}
                    onCustomChange={(qId, value) => {
                      setValidationError(null);
                      setCustomTexts(prev => ({ ...prev, [qId]: value }));
                    }}
                    onExpandCustom={qId => {
                      pendingFocusQuestionId.current = qId;
                      setExpandedCustomIds(prev => ({ ...prev, [qId]: true }));
                    }}
                  />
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
