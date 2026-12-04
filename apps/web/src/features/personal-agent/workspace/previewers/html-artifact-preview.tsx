import { buildHtmlRuntime } from '@dontskb/editor/browser/html-runtime';
import { Settings2, ShieldCheck } from 'lucide-react';
import { type ReactNode, useId, useMemo, useState } from 'react';
import { getPlatform } from '../../../../platform/runtime';
import { HtmlPreview } from '../../../html/html-preview';
import { Button } from '../../cuelark/button';
import { Popover, PopoverContent, PopoverTrigger } from '../../cuelark/popover';
import { Switch } from '../../cuelark/switch';
import { ToggleGroup, ToggleGroupItem } from '../../cuelark/toggle-group';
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
  const [allowExternal, setAllowExternal] = useState(true);
  const resourceSwitchId = useId();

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

  const showTopBar = !isControlled || !!headerMeta || (mode === 'preview' && detectedOrigins.length > 0);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
      {showTopBar && (
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-xs text-kb-fg-muted">
            {headerMeta}
            {mode === 'preview' && (
              <span className="inline-flex items-center gap-1 text-[11px] text-kb-fg-faint">
                <ShieldCheck aria-hidden className="size-3" />
                隔离预览
              </span>
            )}
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {mode === 'preview' && detectedOrigins.length > 0 && (
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="ghost" size="sm" className="pointer-coarse:min-h-11">
                    <Settings2 aria-hidden />
                    预览设置
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" aria-label="预览设置" className="flex w-auto items-center gap-3 text-sm">
                  <label htmlFor={resourceSwitchId} title={`此文件引用了 ${detectedOrigins.length} 个外部来源`}>
                    加载外部资源
                  </label>
                  <Switch id={resourceSwitchId} checked={allowExternal} onCheckedChange={setAllowExternal} />
                </PopoverContent>
              </Popover>
            )}
            {!isControlled && (
              <ToggleGroup
                type="single"
                aria-label="HTML 显示方式"
                size="sm"
                value={mode}
                onValueChange={value => {
                  if (value === 'preview' || value === 'source') setMode(value);
                }}
              >
                <ToggleGroupItem value="preview">预览</ToggleGroupItem>
                <ToggleGroupItem value="source">源码</ToggleGroupItem>
              </ToggleGroup>
            )}
          </div>
        </div>
      )}

      <div
        className={
          mode === 'preview'
            ? 'flex min-h-[380px] min-w-0 flex-1 flex-col overflow-hidden rounded-kb-surface bg-kb-surface shadow-kb-card'
            : 'hidden'
        }
      >
        <HtmlPreview source={source} externalResources={allowExternal} title={title || fileName} height="100%" />
      </div>
      {mode === 'source' && <CodeTextPreview text={source} fileName={fileName} languageHint="html" />}
    </div>
  );
}
