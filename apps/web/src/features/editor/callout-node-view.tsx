import { Callout, type CalloutKind } from '@dontskb/editor';
import { Button } from '@dontskb/ui/kit/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@dontskb/ui/kit/dropdown-menu';
import { NodeViewContent, type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { ChevronDown, Info, Lightbulb, TriangleAlert } from 'lucide-react';
import { useEditorEditable } from './editability-context';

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

  return (
    <NodeViewWrapper
      as="aside"
      className={`callout my-3 rounded-[10px] p-4 ${kind === 'warning' ? 'bg-kb-warning-tint text-kb-warning' : kind === 'tip' ? 'bg-kb-success-tint text-kb-success' : 'bg-kb-tint text-kb-primary'}`}
      data-blockid={node.attrs.blockId}
      data-callout-kind={kind}
      role="group"
      aria-label="提示块"
    >
      <div className="flex items-start gap-3">
        <KindIcon className="mt-1.5 size-4 shrink-0" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2 text-[12px] font-semibold" contentEditable={false}>
            {editable ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 rounded-md px-1 text-current"
                    onKeyDownCapture={event => {
                      if (event.nativeEvent.isComposing || event.keyCode === 229) {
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
                <DropdownMenuContent aria-label="提示类型" onCloseAutoFocus={event => event.preventDefault()}>
                  {(Object.entries(calloutLabels) as Array<[CalloutKind, string]>).map(([value, label]) => {
                    const Icon = calloutIcons[value];
                    return (
                      <DropdownMenuItem key={value} onSelect={() => updateAttributes({ kind: value })}>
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
              <Button variant="ghost" size="sm" className="text-current" onClick={unwrap} aria-label="移除提示框">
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
