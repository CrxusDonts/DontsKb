// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/workspace_theme.dart';
import '../../platform/editor_view.dart';
import '../../ui/core/ui_core.dart';
import 'blog_metadata.dart';

class BlogAboutEditor extends StatefulWidget {
  const BlogAboutEditor({super.key, required this.content});
  final Map<String, dynamic> content;
  @override
  State<BlogAboutEditor> createState() => _BlogAboutEditorState();
}

class _BlogAboutEditorState extends State<BlogAboutEditor> {
  final controller = EditorController();
  bool dirty = false, composing = false, finishing = false;
  String? error;

  Widget _wrapShad(BuildContext context, Widget child) {
    if (ShadTheme.maybeOf(context) != null) return child;
    return ShadTheme(
      data: workspaceShadTheme(Theme.of(context).brightness),
      child: child,
    );
  }

  Future<void> _finish() async {
    if (finishing || composing || controller.operationInProgress) {
      setState(() => error = '请先完成输入或附件上传。');
      return;
    }
    setState(() {
      finishing = true;
      error = null;
    });
    try {
      final snapshot = await controller.requestSnapshot(freeze: true);
      if (!mounted) return;
      if (snapshot == null) {
        setState(() => error = '编辑器尚未就绪或输入尚未完成。');
        return;
      }
      Navigator.pop(context, snapshot);
    } catch (_) {
      if (mounted) setState(() => error = '无法读取 About 内容，请重试。');
    } finally {
      if (mounted) {
        await controller.resumeEditing();
        if (mounted) setState(() => finishing = false);
      }
    }
  }

  Future<void> _cancel() async {
    if (finishing || composing || controller.operationInProgress) {
      setState(() => error = '请先完成输入或附件上传。');
      return;
    }
    setState(() {
      finishing = true;
      error = null;
    });
    try {
      if (controller.isOpen) {
        final snapshot = await controller.requestSnapshot(freeze: true);
        if (snapshot == null) {
          if (mounted) setState(() => error = '无法读取最新正文，请先完成输入后重试。');
          return;
        }
        dirty = dirty || !blogValuesEqual(snapshot, widget.content);
      }
      if (!mounted) return;
      if (dirty) {
        final kb = context.kb;
        final discard = await showDialog<bool>(
          context: context,
          barrierColor: kb.scrim,
          builder: (dialogContext) => _wrapShad(
            dialogContext,
            ShadDialog.alert(
              title: const Text('放弃 About 修改？'),
              description: const Text('放弃后，本次对 About 正文的编辑不会写入站点草稿。'),
              actions: <Widget>[
                ShadButton.outline(
                  size: ShadButtonSize.sm,
                  onPressed: () => Navigator.pop(dialogContext, false),
                  child: const Text('继续编辑'),
                ),
                ShadButton.destructive(
                  size: ShadButtonSize.sm,
                  onPressed: () => Navigator.pop(dialogContext, true),
                  child: const Text('放弃'),
                ),
              ],
            ),
          ),
        );
        if (discard != true || !mounted) return;
      }
      Navigator.pop(context);
    } catch (_) {
      if (mounted) setState(() => error = '无法读取最新正文，请重试。');
    } finally {
      if (mounted) {
        await controller.resumeEditing();
        if (mounted) setState(() => finishing = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return _wrapShad(
      context,
      PopScope(
        canPop: false,
        child: ShadDialog(
          constraints: const BoxConstraints(maxWidth: 820),
          closeIcon: const SizedBox.shrink(),
          title: const Text('编辑 About'),
          description: const Text('修改站点关于页正文，应用后会写入当前站点草稿。'),
          actions: <Widget>[
            ShadButton.outline(
              size: ShadButtonSize.sm,
              enabled: !finishing,
              onPressed: finishing ? null : _cancel,
              child: const Text('取消'),
            ),
            ShadButton(
              size: ShadButtonSize.sm,
              enabled: !finishing,
              onPressed: finishing ? null : _finish,
              child: const Text('应用到站点草稿'),
            ),
          ],
          child: Padding(
            padding: const EdgeInsets.only(top: 12),
            child: SizedBox(
              width: (MediaQuery.sizeOf(context).width - 48).clamp(
                360.0,
                760.0,
              ),
              height: (MediaQuery.sizeOf(context).height * 0.78).clamp(
                280.0,
                520.0,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  if (error != null)
                    Container(
                      margin: const EdgeInsets.only(bottom: 10),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 8,
                      ),
                      decoration: BoxDecoration(
                        color: kb.dangerTint,
                        borderRadius: kb.borderRadiusSurface,
                        border: Border.all(
                          color: kb.danger.withValues(alpha: 0.28),
                        ),
                      ),
                      child: Text(
                        error!,
                        style: kb.uiTextStyle(fontSize: 12.5, color: kb.danger),
                      ),
                    ),
                  // Do not wrap EditorView (WKWebView) in opacity/scale/clip animations.
                  Expanded(
                    child: DecoratedBox(
                      decoration: BoxDecoration(
                        color: kb.surface,
                        border: Border.all(
                          color: kb.line.withValues(alpha: 0.7),
                        ),
                      ),
                      child: Padding(
                        padding: const EdgeInsets.all(1),
                        child: EditorView(
                          documentId: 'blog-about',
                          content: widget.content,
                          controller: controller,
                          onChanged: (_) => dirty = true,
                          onComposingChanged: (value) => composing = value,
                          onSave: _finish,
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
