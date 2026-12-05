import type { BackendComponents } from '@dontskb/api-client';
import { cn } from '@dontskb/ui/kit/cn';
import { Check, PenLine, Plus } from 'lucide-react';
import type { MutableRefObject } from 'react';

type Proposal = BackendComponents['schemas']['AgentProposal'];
type Question = BackendComponents['schemas']['AgentUserInputQuestion'];
type UserInputResponse = NonNullable<
  NonNullable<BackendComponents['schemas']['AgentProposalDetail']['userInput']>['response']
>;

export const USER_INPUT_STATUS_LABELS: Record<Proposal['status'], string> = {
  pending: '待你补充',
  applied: '已回复',
  rejected: '已取消',
  expired: '已过期',
  conflicted: '已冲突',
  executing: '处理中',
  unknown: '状态未知',
  cancelled: '已取消',
};

export const USER_INPUT_STATUS_TONES: Record<Proposal['status'], string> = {
  pending: 'bg-kb-warning-tint text-kb-warning',
  applied: 'bg-kb-success-tint text-kb-success',
  rejected: 'bg-kb-well text-kb-ink-2',
  expired: 'bg-kb-well text-kb-ink-2',
  conflicted: 'bg-kb-warning-tint text-kb-warning',
  executing: 'bg-kb-accent-soft text-kb-accent-fg',
  unknown: 'bg-kb-danger-tint text-kb-danger',
  cancelled: 'bg-kb-well text-kb-ink-2',
};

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

export function UserInputRespondedSummary({
  headerTitle,
  status,
  response,
  questions,
}: {
  headerTitle: string;
  status: Proposal['status'];
  response: UserInputResponse;
  questions: Question[];
}) {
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
          className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium no-underline ${USER_INPUT_STATUS_TONES[status]}`}
        >
          {USER_INPUT_STATUS_LABELS[status]}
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

export function UserInputQuestionField({
  question,
  qIndex,
  totalQuestions,
  showAll,
  selected,
  customValue,
  customFocused,
  customExpanded,
  showShortcutHints,
  busy,
  customInputRefs,
  onToggleOption,
  onCustomFocus,
  onCustomBlur,
  onCustomChange,
  onExpandCustom,
}: {
  question: Question;
  qIndex: number;
  totalQuestions: number;
  showAll: boolean;
  selected: string[];
  customValue: string;
  customFocused: boolean;
  customExpanded: boolean;
  showShortcutHints: boolean;
  busy: boolean;
  customInputRefs: MutableRefObject<Record<string, HTMLTextAreaElement | null>>;
  onToggleOption: (question: Question, optionId: string) => void;
  onCustomFocus: (questionId: string) => void;
  onCustomBlur: (question: Question, value: string) => void;
  onCustomChange: (questionId: string, value: string) => void;
  onExpandCustom: (questionId: string) => void;
}) {
  const isMulti = question.selectionMode === 'multiple';
  const hasCustomValue = Boolean(customValue.trim());
  const lineCount = customValue ? customValue.split('\n').length : 1;
  const customRows =
    question.options.length === 0
      ? Math.min(3, Math.max(2, lineCount))
      : customFocused || lineCount > 1
        ? Math.min(3, Math.max(1, lineCount))
        : 1;

  return (
    <fieldset
      data-question-id={question.id}
      className={cn('m-0 space-y-2 border-0 p-0', showAll && qIndex > 0 && 'pt-3')}
    >
      <legend className="sr-only">{question.prompt}</legend>
      <QuestionPromptHeader question={question} index={qIndex} total={totalQuestions} />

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
              onClick={() => onToggleOption(question, option.id)}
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
                  checked ? 'border-kb-ink bg-kb-ink text-kb-on-primary' : 'border-kb-ink-3/50 bg-transparent',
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
                {option.description && <span className="block text-xs text-kb-ink-2">{option.description}</span>}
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
                    hasCustomValue ? 'border-kb-ink bg-kb-ink text-kb-on-primary' : 'border-transparent text-kb-ink-3',
                  )}
                >
                  {hasCustomValue ? <Check className="size-3 stroke-[2.5]" /> : <PenLine className="size-3.5" />}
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
                  onFocus={() => onCustomFocus(question.id)}
                  onBlur={event => onCustomBlur(question, event.target.value)}
                  onChange={event => onCustomChange(question.id, event.target.value)}
                  className="m-0 min-h-6 max-h-24 w-full min-w-0 flex-1 resize-none border-0 bg-transparent py-0.5 text-[13px] leading-5 text-kb-fg placeholder:text-kb-fg-faint focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                />
              </div>
            ) : (
              <button
                type="button"
                data-slot="ask-custom-trigger"
                disabled={busy}
                onClick={() => onExpandCustom(question.id)}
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
}
