import { ArrowUpRightIcon, CheckIcon, CopyIcon } from '@phosphor-icons/react';
import { type Ref, useState } from 'react';
import { Button, buttonClassName } from '../../ui/button';
import { Input } from '../../ui/input';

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
    <section className="publish-result" aria-label="发布结果">
      <span className="publish-result-icon">
        <CheckIcon size={26} aria-hidden="true" />
      </span>
      <h3 ref={headingRef} tabIndex={-1}>
        {isUpdate ? '博客文章已更新' : '文章已发布'}
      </h3>
      <p role="status">读者现在可以看到这个版本。之后的修改需要再次确认发布。</p>
      <a href={url} target="_blank" rel="noopener noreferrer" className={buttonClassName({ variant: 'primary' })}>
        查看博客文章
        <ArrowUpRightIcon size={16} aria-hidden="true" />
      </a>
      <div className="publish-receipt-url">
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
          {copyState === 'copied' ? (
            <CheckIcon size={18} aria-hidden="true" />
          ) : (
            <CopyIcon size={18} aria-hidden="true" />
          )}
        </Button>
      </div>
      {copyState !== 'idle' && (
        <p className="publish-copy-feedback" role="status">
          {copyState === 'copied' ? '链接已复制' : '无法复制，请选中网址手动复制。'}
        </p>
      )}
    </section>
  );
}
