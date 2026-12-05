import { Callout, type CalloutKind } from '@dontskb/editor';
import { isImeComposing } from '@dontskb/editor/browser/ime';
import { Button } from '@dontskb/ui/kit/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { NodeViewContent, type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { ChevronDown, Info, Lightbulb, TriangleAlert } from 'lucide-react';
import { useEditorEditable } from '../editability-context';

const calloutLabels: Record<CalloutKind, string> = {
  note: '备注',
  tip: '提示',
  warning: '警告',
};

const calloutIcons = { note: Info, tip: Lightbulb, warning: TriangleAlert };

export function CalloutNodeView({ node, updateAttributes, editor, getPos }: NodeViewProps) {
  const editable = useEditorEditable(editor);
  const kind = node.attrs.kind as CalloutKind;
  const KindIcon = calloutIcons[kind];

  const unwrap = () => {
    const position = getPos();
    if (typeof position !== 'number' || !editor.isEditable) return;
    const currentNode = editor.state.doc.nodeAt(position);
    if (currentNode?.type.name !== 'callout') return;
    editor.view.dispatch(editor.state.tr.replaceWith(position, position + currentNode.nodeSize, currentNode.content));
    editor.view.focus();
  };

  const toneClass =
    kind === 'warning'
      ? 'border-kb-amber/25 bg-kb-warning-tint text-kb-accent-fg'
      : kind === 'tip'
        ? 'border-kb-amber/20 bg-kb-accent-soft/75 text-kb-accent-fg'
        : 'border-kb-hairline/70 bg-kb-well/75 text-kb-ink-2';

  return (
    <NodeViewWrapper
      as="aside"
      className={`callout group my-4 rounded-kb-tile border-[0.5px] border-solid px-4 py-3.5 transition-colors duration-150 ${toneClass}`}
      data-blockid={node.attrs.blockId}
      data-callout-kind={kind}
      role="group"
      aria-label="提示块"
    >
      <div className="flex items-start gap-3">
        <KindIcon className="mt-1.5 size-4 shrink-0" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <div
            className="mb-1 flex items-center justify-between gap-2 text-[12px] font-semibold"
            contentEditable={false}
          >
            {editable ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="-ml-1.5 h-7 rounded-full px-2 text-current hover:bg-kb-surface/70"
                    onKeyDownCapture={event => {
                      if (isImeComposing(event)) {
                        event.preventDefault();
                        event.stopPropagation();
                      }
                    }}
                    aria-label="提示类型"
                    onMouseDown={event => event.preventDefault()}
                  >
                    {calloutLabels[kind]}
                    <ChevronDown aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent aria-label="提示类型">
                  {(Object.entries(calloutLabels) as Array<[CalloutKind, string]>).map(([value, label]) => {
                    const Icon = calloutIcons[value];
                    return (
                      <DropdownMenuItem
                        key={value}
                        className={kind === value ? 'bg-kb-well font-medium text-kb-amber' : undefined}
                        onSelect={() => updateAttributes({ kind: value })}
                      >
                        <Icon aria-hidden />
                        {label}
                      </DropdownMenuItem>
                    );
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <span>{calloutLabels[kind]}</span>
            )}
            {editable ? (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 rounded-full px-2.5 text-current opacity-60 transition-[opacity,background-color] duration-150 motion-reduce:transition-none hover:bg-kb-surface/70 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100"
                onClick={unwrap}
                aria-label="移除提示框"
              >
                移除提示框
              </Button>
            ) : null}
          </div>
          <NodeViewContent className="text-kb-fg [&_p]:my-0" />
        </div>
      </div>
    </NodeViewWrapper>
  );
}

const CalloutWithNodeView = Callout.extend({
  addNodeView() {
    return ReactNodeViewRenderer(CalloutNodeView);
  },
});

export function createCalloutNodeViewExtension() {
  return CalloutWithNodeView;
}
