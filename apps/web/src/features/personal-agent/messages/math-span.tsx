import { type ComponentProps, useEffect, useRef } from 'react';
import type { ExtraProps } from 'react-markdown';

function Formula({ source }: { source: string }) {
  const element = useRef<HTMLSpanElement>(null);
  const displayMode = !source.startsWith('\\(');
  useEffect(() => {
    const target = element.current;
    if (!target) return;
    let active = true;
    target.textContent = source;
    void import('katex')
      .then(({ render }) => {
        if (active)
          render(source.slice(2, -2), target, {
            output: 'mathml',
            displayMode,
            trust: false,
            throwOnError: true,
            strict: 'ignore',
            maxExpand: 500,
            maxSize: 12,
          });
      })
      .catch(() => {
        if (active) target.textContent = source;
      });
    return () => {
      active = false;
    };
  }, [source, displayMode]);
  return (
    <span
      ref={element}
      className={
        displayMode ? 'my-3 block max-w-full overflow-x-auto' : 'inline-block max-w-full overflow-x-auto align-middle'
      }
    />
  );
}

export function MathSpan({ node: _node, children, className, ...props }: ComponentProps<'span'> & ExtraProps) {
  return className === 'agent-math' && typeof children === 'string' ? (
    <Formula source={children} />
  ) : (
    <span className={className} {...props}>
      {children}
    </span>
  );
}
