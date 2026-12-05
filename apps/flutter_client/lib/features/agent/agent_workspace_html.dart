// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../app/responsive_layout.dart';
import '../../platform/html_runtime_preview.dart';
import '../../ui/core/ui_core.dart';
import 'agent_workspace_data.dart';
import 'agent_workspace_text.dart';

class AgentWorkspaceHtml extends StatefulWidget {
  const AgentWorkspaceHtml({
    super.key,
    required this.source,
    required this.api,
    this.repository,
    this.showSource,
    this.onShowSourceChanged,
    this.framed = false,
  });

  final String source;
  final ApiClient api;
  final AgentWorkspaceRepository? repository;
  final bool? showSource;
  final ValueChanged<bool>? onShowSourceChanged;
  final bool framed;

  @override
  State<AgentWorkspaceHtml> createState() => _AgentWorkspaceHtmlState();
}

class _AgentWorkspaceHtmlState extends State<AgentWorkspaceHtml> {
  bool _showSource = false;
  bool _allowExternal = true;
  late bool _loadingOrigins;
  late bool _originsVerified;
  int _externalOriginCount = 0;
  late List<String> _excluded;

  bool get _isShowingSource => widget.showSource ?? _showSource;

  void _setShowSource(bool value) {
    if (widget.onShowSourceChanged case final callback?) {
      callback(value);
    } else {
      setState(() => _showSource = value);
    }
  }

  @override
  void initState() {
    super.initState();
    final cached = widget.repository?.peekWebOrigin();
    if (cached != null) {
      _excluded = {widget.api.origin, cached.origin}.toList();
      _originsVerified = true;
      _loadingOrigins = false;
    } else {
      _excluded = [widget.api.origin];
      _originsVerified = false;
      _loadingOrigins = true;
      _loadOrigins();
    }
  }

  Future<void> _loadOrigins() async {
    setState(() => _loadingOrigins = true);
    try {
      final web =
          await (widget.repository?.readWebOrigin() ??
              widget.api.readWebOrigin());
      if (!mounted) return;
      _excluded = {widget.api.origin, web.origin}.toList();
      _originsVerified = true;
    } on Exception {
      if (!mounted) return;
      _excluded = [widget.api.origin];
      _originsVerified = false;
    } finally {
      if (mounted) setState(() => _loadingOrigins = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final controlled = widget.showSource != null;
    final showExternalBar =
        !_isShowingSource && _externalOriginCount > 0 && !_loadingOrigins;
    final showHeaderBar = !controlled || showExternalBar;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (showHeaderBar)
          Container(
            padding: widget.framed
                ? const EdgeInsets.symmetric(horizontal: 12, vertical: 7)
                : const EdgeInsets.only(bottom: 8),
            decoration: widget.framed
                ? BoxDecoration(
                    color: kb.well.withValues(alpha: 0.35),
                    border: Border(
                      bottom: BorderSide(color: kb.hairline, width: 0.5),
                    ),
                  )
                : null,
            child: Wrap(
              crossAxisAlignment: WrapCrossAlignment.center,
              spacing: 8,
              runSpacing: 6,
              children: [
                if (!controlled)
                  AgentWorkspacePreviewMode(
                    label: 'HTML 显示方式',
                    primary: '预览',
                    showSource: _isShowingSource,
                    onChanged: _setShowSource,
                  ),
                if (showExternalBar)
                  if (_originsVerified)
                    if (isCompactViewport(context))
                      PopupMenuButton<bool>(
                        tooltip: '预览设置',
                        icon: Icon(
                          LucideIcons.settings2,
                          size: 16,
                          color: kb.ink2,
                        ),
                        onSelected: (value) =>
                            setState(() => _allowExternal = value),
                        itemBuilder: (menuContext) => [
                          kbPopupMenuItem<bool>(
                            menuContext,
                            value: !_allowExternal,
                            icon: LucideIcons.globe,
                            label: '加载外部资源（$_externalOriginCount 个来源）',
                            selected: _allowExternal,
                          ),
                        ],
                      )
                    else
                      Tooltip(
                        message: '此文件引用了 $_externalOriginCount 个外部来源',
                        child: ShadSwitch(
                          value: _allowExternal,
                          label: const Text('加载外部资源'),
                          onChanged: (value) =>
                              setState(() => _allowExternal = value),
                        ),
                      )
                  else ...[
                    Text(
                      '无法确认应用地址，当前保持离线隔离。',
                      style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                    ),
                    ShadButton.outline(
                      size: ShadButtonSize.sm,
                      onPressed: _loadOrigins,
                      child: const Text('重试读取地址'),
                    ),
                  ],
              ],
            ),
          ),
        Expanded(
          child: IndexedStack(
            index: _isShowingSource ? 1 : 0,
            children: [
              _loadingOrigins
                  ? Padding(
                      padding: const EdgeInsets.all(20),
                      child: KbSkeleton(
                        enabled: true,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: <Widget>[
                            Container(
                              height: 12,
                              width: 140,
                              decoration: BoxDecoration(
                                color: kb.line,
                                borderRadius: kb.borderRadiusMenuItem,
                              ),
                            ),
                            const SizedBox(height: 14),
                            Expanded(
                              child: Container(
                                width: double.infinity,
                                decoration: BoxDecoration(
                                  color: kb.well,
                                  borderRadius: kb.borderRadiusTile,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    )
                  : HtmlRuntimePreview(
                      html: widget.source,
                      externalResources: _originsVerified && _allowExternal,
                      excludedOrigins: _excluded,
                      onExternalOriginCount: (count) {
                        if (_externalOriginCount != count) {
                          setState(() => _externalOriginCount = count);
                        }
                      },
                    ),
              AgentWorkspaceSource(
                source: widget.source,
                languageHint: 'html',
                framed: widget.framed,
              ),
            ],
          ),
        ),
      ],
    );
  }
}
