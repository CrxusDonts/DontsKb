import 'dart:io';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'document_session.dart';

/// Interactive save-status indicator inside `DocumentTopBar`.
class DocumentSaveStatusIndicator extends StatelessWidget {
  const DocumentSaveStatusIndicator({
    super.key,
    required this.session,
    required this.onResolveConflict,
    this.compact = false,
  });

  final DocumentSession session;
  final VoidCallback onResolveConflict;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    const labels = {
      SaveStatus.saved: '已保存',
      SaveStatus.dirty: '未保存',
      SaveStatus.saving: '保存中',
      SaveStatus.conflict: '版本冲突',
      SaveStatus.unknown: '保存结果未知',
      SaveStatus.draftError: '草稿保存失败',
      SaveStatus.error: '保存失败',
    };
    final label = labels[session.status]!;
    final tone = switch (session.status) {
      SaveStatus.saved => KbStatusTone.neutral,
      SaveStatus.dirty => KbStatusTone.warning,
      SaveStatus.saving => KbStatusTone.primary,
      SaveStatus.conflict ||
      SaveStatus.unknown ||
      SaveStatus.draftError ||
      SaveStatus.error => KbStatusTone.danger,
    };
    final Widget indicator = switch (session.status) {
      SaveStatus.saved =>
        compact
            ? Icon(
                LucideIcons.check,
                key: const ValueKey(SaveStatus.saved),
                size: 14,
                color: kb.success.withValues(alpha: 0.85),
              )
            : Row(
                key: const ValueKey(SaveStatus.saved),
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  Icon(
                    LucideIcons.check,
                    size: 13.5,
                    color: kb.success.withValues(alpha: 0.85),
                  ),
                  const SizedBox(width: 4),
                  Text(
                    label,
                    style: kb.uiTextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w500,
                      color: kb.ink2,
                    ),
                  ),
                ],
              ),
      SaveStatus.dirty =>
        compact
            ? KbBreathingDot(
                key: const ValueKey(SaveStatus.dirty),
                color: kb.amber,
                size: 7,
                breathing: true,
              )
            : Container(
                key: const ValueKey(SaveStatus.dirty),
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: kb.accentSoft,
                  borderRadius: kb.borderRadiusFull,
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    KbBreathingDot(color: kb.amber, size: 6, breathing: true),
                    const SizedBox(width: 5),
                    Text(
                      label,
                      style: kb.uiTextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w500,
                        color: kb.accentFg,
                      ),
                    ),
                  ],
                ),
              ),
      SaveStatus.saving =>
        compact
            ? KbSpinner(key: const ValueKey(SaveStatus.saving), color: kb.amber)
            : Container(
                key: const ValueKey(SaveStatus.saving),
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: kb.accentSoft,
                  borderRadius: kb.borderRadiusFull,
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    KbSpinner(color: kb.amber),
                    const SizedBox(width: 5),
                    Text(
                      label,
                      style: kb.uiTextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w500,
                        color: kb.accentFg,
                      ),
                    ),
                  ],
                ),
              ),
      SaveStatus.conflict ||
      SaveStatus.unknown ||
      SaveStatus.draftError ||
      SaveStatus.error => KbStatusPill(
        key: ValueKey(session.status),
        label: label,
        tone: tone,
        icon: null,
        showDot: true,
        breathing: false,
        padding: compact
            ? const EdgeInsets.symmetric(horizontal: 7, vertical: 3)
            : const EdgeInsets.symmetric(horizontal: 9, vertical: 3.5),
      ),
    };
    final VoidCallback? onTap = switch (session.status) {
      SaveStatus.dirty ||
      SaveStatus.draftError ||
      SaveStatus.error ||
      SaveStatus.unknown => session.save,
      SaveStatus.conflict => onResolveConflict,
      _ => null,
    };
    final tooltip = switch (session.status) {
      SaveStatus.saved => '修改已保存到服务器',
      SaveStatus.dirty =>
        compact || Platform.isAndroid ? '点击立即保存' : '点击立即保存（⌘S）',
      SaveStatus.saving => '正在自动保存…',
      SaveStatus.conflict => '点击查看并解决冲突',
      _ => label,
    };

    return Semantics(
      container: true,
      excludeSemantics: true,
      label: '保存状态：$label',
      button: onTap != null,
      child: Tooltip(
        message: tooltip,
        child: MouseRegion(
          cursor: onTap != null
              ? SystemMouseCursors.click
              : SystemMouseCursors.basic,
          child: GestureDetector(
            onTap: onTap,
            child: AnimatedSwitcher(
              duration: KbMotion.fastOf(context),
              switchInCurve: KbMotion.curve,
              switchOutCurve: KbMotion.curve,
              child: indicator,
            ),
          ),
        ),
      ),
    );
  }
}
