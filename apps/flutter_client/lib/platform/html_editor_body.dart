import 'package:desktop_drop/desktop_drop.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../ui/core/ui_core.dart';
import 'html_runtime_preview.dart';

/// Responsive body for `HtmlEditorDialog`: file selector, metadata inputs,
/// drag-and-drop source editor, and sandboxed HTML preview.
class HtmlEditorBody extends StatelessWidget {
  const HtmlEditorBody({
    super.key,
    required this.compact,
    required this.filename,
    required this.loading,
    required this.locked,
    required this.dragging,
    required this.externalResources,
    required this.error,
    required this.canRetryOriginal,
    required this.sourceController,
    required this.titleController,
    required this.captionController,
    required this.heightController,
    required this.previewSource,
    required this.previewExternal,
    required this.previewRevision,
    required this.excludedOrigin,
    required this.onPickFile,
    required this.onRetryLoadOriginal,
    required this.onTitleChanged,
    required this.onExternalResourcesChanged,
    required this.onDragEntered,
    required this.onDragExited,
    required this.onDragDone,
    required this.onSourceChanged,
  });

  final bool compact;
  final String filename;
  final bool loading;
  final bool locked;
  final bool dragging;
  final bool externalResources;
  final String? error;
  final bool canRetryOriginal;
  final TextEditingController sourceController;
  final TextEditingController titleController;
  final TextEditingController captionController;
  final TextEditingController heightController;
  final String? previewSource;
  final bool previewExternal;
  final int previewRevision;
  final String excludedOrigin;
  final VoidCallback? onPickFile;
  final VoidCallback? onRetryLoadOriginal;
  final ValueChanged<String> onTitleChanged;
  final ValueChanged<bool>? onExternalResourcesChanged;
  final ValueChanged<DropEventDetails> onDragEntered;
  final ValueChanged<DropEventDetails> onDragExited;
  final ValueChanged<DropDoneDetails> onDragDone;
  final ValueChanged<String> onSourceChanged;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final fileControls = Wrap(
      spacing: 8,
      runSpacing: 6,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: [
        ShadButton.outline(
          size: ShadButtonSize.sm,
          onPressed: onPickFile,
          leading: const Icon(LucideIcons.upload, size: 14),
          child: const Text('选择 HTML 文件'),
        ),
        Text(
          filename,
          style: kb.uiTextStyle(fontSize: 12.5, color: kb.fgMuted),
        ),
        if (loading)
          KbLoadingStatus(
            '正在读取…',
            style: kb.uiTextStyle(fontSize: 12.5, color: kb.fgMuted),
          ),
        if (canRetryOriginal)
          ShadButton.ghost(
            size: ShadButtonSize.sm,
            onPressed: onRetryLoadOriginal,
            child: const Text('重试读取'),
          ),
      ],
    );
    final titleField = TextField(
      controller: titleController,
      readOnly: locked,
      onChanged: onTitleChanged,
      maxLength: 200,
      decoration: const InputDecoration(labelText: '标题'),
    );
    final captionField = TextField(
      controller: captionController,
      readOnly: locked,
      maxLength: 2000,
      decoration: const InputDecoration(labelText: '说明（可选）'),
    );
    final heightField = TextField(
      controller: heightController,
      readOnly: locked,
      keyboardType: TextInputType.number,
      decoration: const InputDecoration(labelText: '高度（280–960）'),
    );
    final metadataFields = compact
        ? Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              titleField,
              const SizedBox(height: 6),
              captionField,
              const SizedBox(height: 6),
              heightField,
            ],
          )
        : Wrap(
            spacing: 12,
            runSpacing: 8,
            children: [
              SizedBox(width: 260, child: titleField),
              SizedBox(width: 260, child: captionField),
              SizedBox(width: 120, child: heightField),
            ],
          );
    final externalResourcesSwitch = SwitchListTile(
      contentPadding: EdgeInsets.zero,
      title: const Text('加载外部资源'),
      subtitle: const Text('预览仅允许经检查的公共 HTTPS 静态资源，排除知识库 API；关闭后仅使用内嵌资源。'),
      value: externalResources,
      onChanged: onExternalResourcesChanged,
    );
    final editor = DropTarget(
      enable: !locked && !loading,
      onDragEntered: onDragEntered,
      onDragExited: onDragExited,
      onDragDone: onDragDone,
      child: Container(
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(
          color: dragging ? kb.accentSoft : kb.well.withValues(alpha: 0.55),
          border: Border.all(
            color: dragging ? kb.amber : kb.hairline,
            width: dragging ? 1.0 : 0.5,
          ),
          borderRadius: kb.borderRadiusTile,
        ),
        child: TextField(
          controller: sourceController,
          readOnly: locked || loading,
          expands: !compact,
          maxLines: compact ? 8 : null,
          minLines: compact ? 6 : null,
          onChanged: onSourceChanged,
          style: kb.monoTextStyle(fontSize: 12.5),
          decoration: const InputDecoration(
            labelText: 'HTML 源码',
            hintText: '粘贴源码或拖入 .html / .htm 文件',
            border: InputBorder.none,
            enabledBorder: InputBorder.none,
            focusedBorder: InputBorder.none,
            filled: false,
          ),
        ),
      ),
    );
    final preview = Container(
      decoration: BoxDecoration(
        border: Border.all(color: kb.hairline, width: 0.5),
        borderRadius: kb.borderRadiusTile,
      ),
      child: previewSource == null
          ? Center(
              child: Text(
                '选择“更新预览”以隔离运行',
                style: kb.uiTextStyle(fontSize: 12.5, color: kb.fgFaint),
              ),
            )
          : HtmlRuntimePreview(
              key: ValueKey(previewRevision),
              html: previewSource!,
              externalResources: previewExternal,
              excludedOrigins: [excludedOrigin],
            ),
    );

    if (compact) {
      return SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            fileControls,
            const SizedBox(height: 10),
            metadataFields,
            externalResourcesSwitch,
            if (error != null) ...[
              Text(
                error!,
                style: kb.uiTextStyle(fontSize: 12.5, color: kb.danger),
              ),
              const SizedBox(height: 8),
            ],
            editor,
            const SizedBox(height: 10),
            SizedBox(height: 220, child: preview),
          ],
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        fileControls,
        const SizedBox(height: 8),
        metadataFields,
        externalResourcesSwitch,
        if (error != null)
          Text(error!, style: kb.uiTextStyle(fontSize: 12.5, color: kb.danger)),
        const SizedBox(height: 8),
        Expanded(
          child: LayoutBuilder(
            builder: (context, constraints) {
              if (constraints.maxWidth < 600) {
                return Column(
                  children: [
                    Expanded(child: editor),
                    const SizedBox(height: 8),
                    Expanded(child: preview),
                  ],
                );
              }
              return Row(
                children: [
                  Expanded(child: editor),
                  const SizedBox(width: 12),
                  Expanded(child: preview),
                ],
              );
            },
          ),
        ),
      ],
    );
  }
}

List<Widget> buildHtmlEditorActions({
  required bool saving,
  required bool locked,
  required bool loading,
  required bool hasPendingSubmission,
  required VoidCallback onCancel,
  required VoidCallback onPreview,
  required VoidCallback onSubmit,
}) => [
  ShadButton.ghost(
    size: ShadButtonSize.sm,
    onPressed: saving ? null : onCancel,
    child: Text(hasPendingSubmission ? '放弃并关闭' : '取消'),
  ),
  ShadButton.outline(
    size: ShadButtonSize.sm,
    onPressed: locked || loading ? null : onPreview,
    child: const Text('更新预览'),
  ),
  ShadButton(
    size: ShadButtonSize.sm,
    onPressed: saving || loading ? null : onSubmit,
    child: KbBusyLabel(
      busy: saving,
      label: hasPendingSubmission ? '重试提交' : '保存',
      busyLabel: '正在保存',
    ),
  ),
];
