import { ArrowUpRight, Check, Copy } from 'lucide-react';
import { type Ref, useState } from 'react';
import { Button } from '@dontskb/ui/kit/button';
import { Input } from '@dontskb/ui/kit/input';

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
      <span className="grid size-13 place-items-center rounded-full border border-transparent bg-kb-tint text-kb-primary forced-colors:border-current">
        <Check size={26} aria-hidden="true" />
      </span>
      <h3 ref={headingRef} tabIndex={-1}>
        {isUpdate ? '博客文章已更新' : '文章已发布'}
      </h3>
      <p role="status">读者现在可以看到这个版本。之后的修改需要再次确认发布。</p>
      <Button asChild variant="primary">
        <a href={url} target="_blank" rel="noopener noreferrer">
          查看博客文章
          <ArrowUpRight size={16} aria-hidden="true" />
        </a>
      </Button>
      <div className="flex w-full min-w-0 items-center gap-1 rounded-kb-control border border-kb-line bg-kb-subtle p-1 [&_input]:min-w-0 [&_input]:flex-1 [&_input]:text-ellipsis [&_input]:border-0 [&_input]:bg-transparent [&_input]:text-xs">
        <Input
          aria-label="已发布文章网址"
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
        <Button variant="ghost" aria-label="复制链接" title="复制链接" onClick={() => void copy()}>
          {copyState === 'copied' ? <Check size={18} aria-hidden="true" /> : <Copy size={18} aria-hidden="true" />}
        </Button>
      </div>
      {copyState !== 'idle' && (
        <p className="text-xs" role="status">
          {copyState === 'copied' ? '链接已复制' : '无法复制，请选中网址手动复制。'}
        </p>
      )}
    </section>
  );
}
