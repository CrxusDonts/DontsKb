// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../app/responsive_layout.dart';
import '../../platform/html_runtime_preview.dart';
import '../../ui/core/ui_core.dart';
import 'agent_workspace_text.dart';

class AgentWorkspaceHtml extends StatefulWidget {
  const AgentWorkspaceHtml({
    super.key,
    required this.source,
    required this.api,
    this.showSource,
    this.onShowSourceChanged,
    this.framed = false,
  });

  final String source;
  final ApiClient api;
  final bool? showSource;
  final ValueChanged<bool>? onShowSourceChanged;
  final bool framed;

  @override
  State<AgentWorkspaceHtml> createState() => _AgentWorkspaceHtmlState();
}

class _AgentWorkspaceHtmlState extends State<AgentWorkspaceHtml> {
  bool _showSource = false;
  bool _allowExternal = true;
  bool _loadingOrigins = true;
  bool _originsVerified = false;
  int _externalOriginCount = 0;
  late List<String> _excluded = [widget.api.origin];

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
    _loadOrigins();
  }

  Future<void> _loadOrigins() async {
    setState(() => _loadingOrigins = true);
    try {
      final web = await widget.api.readWebOrigin();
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
                    color: kb.panel,
                    border: Border(bottom: BorderSide(color: kb.line)),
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
                        icon: const Icon(LucideIcons.settings2, size: 16),
                        onSelected: (value) =>
                            setState(() => _allowExternal = value),
                        itemBuilder: (_) => [
                          CheckedPopupMenuItem(
                            value: !_allowExternal,
                            checked: _allowExternal,
                            child: Text('加载外部资源（$_externalOriginCount 个来源）'),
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
          child: KbViewTransition(
            destination: _isShowingSource,
            child: _isShowingSource
                ? AgentWorkspaceSource(
                    source: widget.source,
                    languageHint: 'html',
                    framed: widget.framed,
                  )
                : _loadingOrigins
                ? Center(
                    child: KbLoadingStatus(
                      '正在准备隔离预览…',
                      style: kb.uiTextStyle(fontSize: 12.5, color: kb.fgMuted),
                    ),
                  )
                : HtmlRuntimePreview(
                    html: widget.source,
                    externalResources: _originsVerified && _allowExternal,
                    excludedOrigins: _excluded,
                    onExternalOriginCount: (count) => setState(() {
                      _externalOriginCount = count;
                    }),
                  ),
          ),
        ),
      ],
    );
  }
}
