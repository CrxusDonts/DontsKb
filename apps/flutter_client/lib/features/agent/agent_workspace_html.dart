// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../platform/html_runtime_preview.dart';
import 'agent_workspace_text.dart';

class AgentWorkspaceHtml extends StatefulWidget {
  const AgentWorkspaceHtml({
    super.key,
    required this.source,
    required this.api,
  });

  final String source;
  final ApiClient api;

  @override
  State<AgentWorkspaceHtml> createState() => _AgentWorkspaceHtmlState();
}

class _AgentWorkspaceHtmlState extends State<AgentWorkspaceHtml> {
  bool _showSource = false;
  bool _allowExternal = false;
  bool _loadingOrigins = true;
  bool _originsVerified = false;
  int _externalOriginCount = 0;
  late List<String> _excluded = [widget.api.origin];

  @override
  void initState() {
    super.initState();
    _loadOrigins();
  }

  Future<void> _loadOrigins() async {
    setState(() {
      _loadingOrigins = true;
      _allowExternal = false;
    });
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
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      Wrap(
        crossAxisAlignment: WrapCrossAlignment.center,
        spacing: 8,
        runSpacing: 6,
        children: [
          AgentWorkspacePreviewMode(
            label: 'HTML 显示方式',
            primary: '预览',
            showSource: _showSource,
            onChanged: (value) => setState(() => _showSource = value),
          ),
          if (!_showSource && _externalOriginCount > 0 && !_loadingOrigins)
            if (_originsVerified) ...[
              Text(
                _allowExternal
                    ? '已允许外部静态资源'
                    : '已拦截 $_externalOriginCount 个外部资源源',
              ),
              ShadButton.outline(
                size: ShadButtonSize.sm,
                onPressed: () =>
                    setState(() => _allowExternal = !_allowExternal),
                child: Text(_allowExternal ? '恢复离线隔离' : '允许外部资源'),
              ),
            ] else ...[
              const Text('无法确认应用地址，当前保持离线隔离。'),
              ShadButton.outline(
                size: ShadButtonSize.sm,
                onPressed: _loadOrigins,
                child: const Text('重试读取地址'),
              ),
            ],
        ],
      ),
      const SizedBox(height: 8),
      Expanded(
        child: _showSource
            ? AgentWorkspaceSource(source: widget.source, languageHint: 'html')
            : _loadingOrigins
            ? const Center(child: Text('正在准备隔离预览…'))
            : HtmlRuntimePreview(
                html: widget.source,
                externalResources: _allowExternal,
                excludedOrigins: _excluded,
                onExternalOriginCount: (count) => setState(() {
                  _externalOriginCount = count;
                  if (count == 0) _allowExternal = false;
                }),
              ),
      ),
    ],
  );
}
