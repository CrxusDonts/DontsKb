import { cn } from '@dontskb/ui/kit/cn';

/**
 * Scheme 2 轻透暖纸风 · Agent 等待响应的 1% 赤陶橙呼吸星芒。
 * 静止左对齐于 Agent 即将作答的位置，无冗余文字噪声；保留 sr-only 供读屏识别。
 */
export function AgentPresenceSpark({
  label = 'Agent 正在响应',
  className,
}: {
  label?: string | undefined;
  className?: string | undefined;
}) {
  return (
    <div
      role="status"
      aria-label={label}
      data-slot="agent-presence-spark"
      className={cn('inline-flex items-center py-1.5 text-kb-accent', className)}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        fill="currentColor"
        className="size-3.5 motion-safe:animate-[kb-spark-breathe_1.8s_ease-in-out_infinite]"
      >
        <path d="M8 1.25c.38 3.65 1.1 4.37 4.75 4.75-3.65.38-4.37 1.1-4.75 4.75-.38-3.65-1.1-4.37-4.75-4.75 3.65-.38 4.37-1.1 4.75-4.75Z" />
      </svg>
      <span className="sr-only">{label}</span>
    </div>
  );
}
