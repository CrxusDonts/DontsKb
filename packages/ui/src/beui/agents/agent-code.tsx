// BeUI AgentCode adapter: plain safe text by default; highlighting is a consumer slot.
import type { ReactNode } from 'react';
export type AgentCodeLanguage = string;
export function AgentCodeLine({ code, className }: { code: string; tokens?: unknown; className?: string }) {
  return <span className={className}>{code || '\u200b'}</span>;
}
export function AgentCode({
  code,
  className,
  renderCode,
  language,
}: {
  code: string;
  language?: string;
  className?: string;
  renderCode?: ((code: string, language?: string) => ReactNode) | undefined;
  wrap?: boolean;
  showLineNumbers?: boolean;
}) {
  return (
    <pre className={`m-0 overflow-auto p-3 font-mono text-xs ${className ?? ''}`}>
      <code>{renderCode ? renderCode(code, language) : code}</code>
    </pre>
  );
}
