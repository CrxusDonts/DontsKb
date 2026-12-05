import { Button, IconButton } from '@dontskb/ui/kit/button';
import { Input } from '@dontskb/ui/kit/input';
import { Tooltip, TooltipProvider } from '@dontskb/ui/kit/tooltip';
import { Check, Copy } from 'lucide-react';
import { type Ref, useState } from 'react';

export function PublicationResult({
  url,
  isUpdate,
  headingRef,
}: {
  url: string;
  isUpdate: boolean;
  headingRef?: Ref<HTMLHeadingElement>;
}) {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
  };
  return (
    <section
      className="flex flex-col items-center gap-4.5 text-center [&_h3]:m-0 [&_h3]:text-[22px] [&_h3]:font-semibold [&_h3]:outline-none [&>p]:m-0 [&>p]:max-w-[360px] [&>p]:text-[13px] [&>p]:leading-relaxed [&>p]:text-kb-fg-muted"
      aria-label="发布结果"
    >
      <span className="grid size-13 place-items-center rounded-full border border-transparent bg-kb-accent-soft text-kb-amber forced-colors:border-current">
        <Check size={26} aria-hidden="true" />
      </span>
      <h3 ref={headingRef} tabIndex={-1} className="font-kb-ui tracking-[-0.015em] text-kb-ink">
        {isUpdate ? '文章更新已确认' : '文章公开版本已确认'}
      </h3>
      <p>公开页面已更新，可以通过下方链接查看。</p>
      <Button asChild variant="primary">
        <a href={url} target="_blank" rel="noopener noreferrer">
          查看博客页面
        </a>
      </Button>
      <div className="flex w-full min-w-0 items-center gap-1 rounded-full border-0 bg-kb-well/75 p-1 pl-3 [&_input]:min-w-0 [&_input]:flex-1 [&_input]:text-ellipsis [&_input]:border-0 [&_input]:bg-transparent [&_input]:font-kb-mono [&_input]:text-xs [&_input]:shadow-none">
        <Input
          aria-label="博客文章网址"
          value={url}
          readOnly
          onFocus={event => event.currentTarget.select()}
          onClick={event => {
            const input = event.currentTarget;
            // WebKit applies the native click caret after the React handler.
            requestAnimationFrame(() => {
              if (document.activeElement === input) input.select();
            });
          }}
        />
        <TooltipProvider>
          <Tooltip content={copyState === 'copied' ? '已复制' : '复制链接'}>
            <IconButton
              variant="ghost"
              size="sm"
              label="复制链接"
              icon={
                copyState === 'copied' ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />
              }
              onClick={() => void copy()}
            />
          </Tooltip>
        </TooltipProvider>
      </div>
      {copyState !== 'idle' && (
        <p className="text-xs" role="status">
          {copyState === 'copied' ? '链接已复制' : '无法复制，请选中网址手动复制。'}
        </p>
      )}
    </section>
  );
}
