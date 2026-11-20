import { Badge } from '@dontskb/ui/kit/badge';
import { Button } from '@dontskb/ui/kit/button';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { ShieldCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import { getPlatform } from '../../../../platform/runtime';
import { HtmlPreview } from '../../../html/html-preview';
import { buildHtmlRuntime } from '../../../html/html-runtime';
import { CodeTextPreview } from './code-text-preview';

export function HtmlArtifactPreview({
  source,
  title,
  fileName,
}: {
  source: string;
  title: string;
  fileName: string;
}) {
  const [mode, setMode] = useState<'preview' | 'source'>('preview');
  const [allowExternal, setAllowExternal] = useState(false);

  const detectedOrigins = useMemo(() => {
    try {
      const origin = typeof location !== 'undefined' ? location.origin : '';
      return buildHtmlRuntime(source, {
        externalResources: false,
        instanceId: 'inspect',
        excludedOrigins: [origin, getPlatform().apiOrigin].filter(Boolean),
      }).externalOrigins;
    } catch {
      return [];
    }
  }, [source]);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            aria-label="HTML 显示方式"
            size="sm"
            value={mode}
            onValueChange={setMode}
            options={[
              { value: 'preview', label: '预览' },
              { value: 'source', label: '源码' },
            ]}
          />
          <Badge tone="neutral">
            <ShieldCheck aria-hidden />
            隔离预览
          </Badge>
        </div>
        {mode === 'preview' && detectedOrigins.length > 0 && (
          <div className="flex items-center gap-1.5 text-xs text-kb-fg-muted">
            <span>{allowExternal ? '已允许外部静态资源' : `已拦截 ${detectedOrigins.length} 个外部资源源`}</span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setAllowExternal(current => !current)}
            >
              {allowExternal ? '恢复离线隔离' : '允许外部资源'}
            </Button>
          </div>
        )}
      </div>

      {mode === 'preview' ? (
        <div className="flex min-h-[380px] flex-1 flex-col">
          <HtmlPreview
            source={source}
            externalResources={allowExternal}
            title={title || fileName}
            height="100%"
          />
        </div>
      ) : (
        <CodeTextPreview text={source} fileName={fileName} languageHint="html" />
      )}
    </div>
  );
}
