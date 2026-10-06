import { ToolbarButton } from '../../ui/toolbar-button';
import { Callout, type CalloutKind } from '@dontskb/editor';
import { InfoIcon, LightbulbIcon, WarningIcon } from '@phosphor-icons/react';
import { NodeViewContent, type NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { Select } from '../../ui/select';
import { useEditorEditable } from './editability-context';

const calloutLabels: Record<CalloutKind, string> = {
  note: '备注',
  tip: '提示',
  warning: '警告',
};

const calloutIcons = { note: InfoIcon, tip: LightbulbIcon, warning: WarningIcon };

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
      className={`callout callout-${kind}`}
      data-blockid={node.attrs.blockId}
      data-callout-kind={kind}
      role="group"
      aria-label="提示块"
    >
      <div className="callout-toolbar" contentEditable={false}>
        <KindIcon className="callout-kind-icon" size={18} weight="duotone" aria-hidden="true" />
        {editable ? (
          <label>
            <span className="sr-only">提示类型</span>
            <Select
              size="sm"
              aria-label="提示类型"
              value={kind}
              renderIcon={value => {
                const Icon = calloutIcons[value as CalloutKind];
                return <Icon size={16} className={`callout-menu-icon callout-menu-icon-${value}`} aria-hidden="true" />;
              }}
              onValueChange={kind => updateAttributes({ kind })}
            >
              {(Object.entries(calloutLabels) as Array<[CalloutKind, string]>).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </label>
        ) : (
          <span className="callout-kind-label">{calloutLabels[kind]}</span>
        )}
        {editable ? (
          <ToolbarButton type="button" onClick={unwrap} aria-label="移除提示框">
            移除提示框
          </ToolbarButton>
        ) : null}
      </div>
      <NodeViewContent className="callout-content" />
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
