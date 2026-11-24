import { Badge } from '@dontskb/ui/kit/badge';
import { Button } from '@dontskb/ui/kit/button';
import { Segmented } from '@dontskb/ui/kit/segmented';
import { ShieldCheck } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';
import { getPlatform } from '../../../../platform/runtime';
import { HtmlPreview } from '../../../html/html-preview';
import { buildHtmlRuntime } from '../../../html/html-runtime';
import type { ArtifactViewMode } from '../workspace-types';
import { CodeTextPreview } from './code-text-preview';

export function HtmlArtifactPreview({
  source,
  title,
  fileName,
  headerMeta,
  viewMode,
  onViewModeChange,
}: {
  source: string;
  title: string;
  fileName: string;
  headerMeta?: ReactNode;
  viewMode?: ArtifactViewMode | undefined;
  onViewModeChange?: ((mode: ArtifactViewMode) => void) | undefined;
}) {
  const [internalMode, setInternalMode] = useState<ArtifactViewMode>('preview');
  const [allowExternal, setAllowExternal] = useState(false);

  const isControlled = viewMode !== undefined;
  const mode = isControlled ? viewMode : internalMode;
  const setMode = (next: ArtifactViewMode) => {
    if (!isControlled) setInternalMode(next);
    onViewModeChange?.(next);
  };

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

  const showTopBar = !isControlled || !!headerMeta || mode === 'preview';

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2.5">
      {showTopBar && (
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-xs text-kb-fg-muted">
            {headerMeta}
            {mode === 'preview' && (
              <Badge tone="neutral">
                <ShieldCheck aria-hidden />
                隔离预览
              </Badge>
            )}
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {mode === 'preview' && detectedOrigins.length > 0 && (
              <div className="flex items-center gap-1.5 text-xs text-kb-fg-muted">
                <span>{allowExternal ? '已允许外部静态资源' : `已拦截 ${detectedOrigins.length} 个外部资源源`}</span>
                <Button size="sm" variant="ghost" onClick={() => setAllowExternal(current => !current)}>
                  {allowExternal ? '恢复离线隔离' : '允许外部资源'}
                </Button>
              </div>
            )}
            {!isControlled && (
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
            )}
          </div>
        </div>
      )}

      {mode === 'preview' ? (
        <div className="flex min-h-[380px] min-w-0 flex-1 flex-col overflow-hidden rounded-kb-surface border border-kb-line bg-kb-surface shadow-kb-surface">
          <HtmlPreview source={source} externalResources={allowExternal} title={title || fileName} height="100%" />
        </div>
      ) : (
        <CodeTextPreview text={source} fileName={fileName} languageHint="html" />
      )}
    </div>
  );
}
