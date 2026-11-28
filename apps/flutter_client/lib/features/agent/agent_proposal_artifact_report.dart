import 'dart:convert';
import 'dart:typed_data';
import 'dart:ui' as ui;

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/asset_service.dart';
import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';

Future<void> verifyArtifactPage(Uint8List bytes) async {
  final codec = await ui.instantiateImageCodec(
    bytes,
    targetWidth: 64,
    allowUpscaling: false,
  );
  try {
    (await codec.getNextFrame()).image.dispose();
  } finally {
    codec.dispose();
  }
}

class AgentProposalArtifactReport extends StatefulWidget {
  const AgentProposalArtifactReport({
    super.key,
    required this.report,
    required this.assets,
    required this.onResourceFailure,
  });

  final Map<String, dynamic> report;
  final AssetService assets;
  final void Function(String key, bool failed) onResourceFailure;

  @override
  State<AgentProposalArtifactReport> createState() =>
      _AgentProposalArtifactReportState();
}

class _AgentProposalArtifactReportState
    extends State<AgentProposalArtifactReport> {
  String? _page;
  Future<Uint8List?>? _image;
  Future<String?>? _source;

  String? get _sourceId => widget.report['sourceAssetId'] as String?;
  List<Map<String, dynamic>> get _pages => agentList(widget.report['pages']);

  @override
  void initState() {
    super.initState();
    if (_pages.firstOrNull?['assetId'] case final String id) {
      _page = id;
      _image = _loadImage(id);
    }
  }

  Future<Uint8List?> _loadImage(String id) async {
    try {
      final bytes = await widget.assets.read(id);
      await verifyArtifactPage(bytes);
      if (mounted) widget.onResourceFailure('page:$id', false);
      return bytes;
    } catch (_) {
      if (mounted) widget.onResourceFailure('page:$id', true);
      return null;
    }
  }

  Future<String?> _loadSource(String id) async {
    try {
      final bytes = await widget.assets.readWithLimit(id, 5 * 1024 * 1024);
      if (bytes.isEmpty) throw const FormatException('源码为空');
      final source = utf8.decode(bytes);
      if (mounted) widget.onResourceFailure('source:$id', false);
      return source;
    } catch (_) {
      if (mounted) widget.onResourceFailure('source:$id', true);
      return null;
    }
  }

  void _selectPage(String? id) {
    if (id == null) return;
    setState(() {
      _page = id;
      _image = _loadImage(id);
    });
  }

  @override
  Widget build(BuildContext context) {
    final report = widget.report;
    final sourceId = _sourceId;
    final page = _page;
    final kb = context.kb;
    return Container(
      decoration: BoxDecoration(
        color: kb.surface,
        borderRadius: kb.borderRadiusCard,
        border: Border.all(color: kb.line),
      ),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              switch (report['kind']) {
                'drawio' => 'Draw.io 完整图源',
                'mermaid' => 'Mermaid 图形',
                'html' => 'HTML 作品',
                _ => '作品',
              },
              style: kb.uiTextStyle(
                fontSize: 13.5,
                fontWeight: FontWeight.w600,
                color: kb.fg,
              ),
            ),
            const SizedBox(height: 2),
            Text(
              '校验状态 · ${const {'preparing': '准备中', 'needs_correction': '需修正', 'ready': '就绪', 'bound': '已绑定', 'repair_stopped': '已停止修复', 'unavailable': '无法读取'}[report['status']] ?? '待核实'}',
              style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
            ),
            for (final warning in agentList(report['warnings']))
              if (warning['desc'] case final String desc)
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Text(
                    desc,
                    style: kb.uiTextStyle(fontSize: 12.5, color: kb.warning),
                  ),
                ),
            for (final issue in agentList(report['issues']))
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text(
                  '${issue['path'] ?? ''}：${issue['message'] ?? ''}',
                  style: kb.uiTextStyle(fontSize: 12.5, color: kb.danger),
                ),
              ),
            if (page != null) ...[
              const SizedBox(height: 8),
              DropdownButton<String>(
                isExpanded: true,
                value: page,
                onChanged: _selectPage,
                items: [
                  for (final item in _pages)
                    if (item['assetId'] case final String id)
                      DropdownMenuItem(
                        value: id,
                        child: Text(
                          '${item['name'] ?? '预览'}',
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                ],
              ),
              FutureBuilder(
                key: ObjectKey(_image),
                future: _image,
                builder: (context, snapshot) {
                  if (snapshot.connectionState != ConnectionState.done) {
                    return Padding(
                      padding: const EdgeInsets.symmetric(vertical: 8),
                      child: Semantics(
                        label: '正在加载预览',
                        child: ExcludeSemantics(
                          child: KbSkeleton(
                            enabled: true,
                            child: Container(
                              height: 140,
                              decoration: BoxDecoration(
                                color: kb.line,
                                borderRadius: kb.borderRadiusControl,
                              ),
                            ),
                          ),
                        ),
                      ),
                    );
                  }
                  final bytes = snapshot.data;
                  if (bytes == null) {
                    return Align(
                      alignment: Alignment.centerLeft,
                      child: ShadButton.outline(
                        size: ShadButtonSize.sm,
                        onPressed: () => _selectPage(page),
                        child: const Text('重新加载预览'),
                      ),
                    );
                  }
                  return ConstrainedBox(
                    constraints: const BoxConstraints(maxHeight: 340),
                    child: Image.memory(
                      bytes,
                      fit: BoxFit.contain,
                      cacheWidth: 900,
                      errorBuilder: (context, _, _) {
                        WidgetsBinding.instance.addPostFrameCallback((_) {
                          if (mounted && page == _page) {
                            widget.onResourceFailure('page:$page', true);
                          }
                        });
                        return Align(
                          alignment: Alignment.centerLeft,
                          child: ShadButton.outline(
                            size: ShadButtonSize.sm,
                            onPressed: () => _selectPage(page),
                            child: const Text('重新加载预览'),
                          ),
                        );
                      },
                    ),
                  );
                },
              ),
            ],
            if (sourceId != null)
              FutureBuilder(
                key: ObjectKey(_source),
                future: _source,
                builder: (context, snapshot) {
                  if (snapshot.connectionState == ConnectionState.waiting) {
                    return Padding(
                      padding: const EdgeInsets.symmetric(vertical: 8),
                      child: Semantics(
                        label: '正在加载源码',
                        child: ExcludeSemantics(
                          child: KbSkeleton(
                            enabled: true,
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              mainAxisSize: MainAxisSize.min,
                              children: <Widget>[
                                Container(
                                  height: 12,
                                  width: double.infinity,
                                  decoration: BoxDecoration(
                                    color: kb.line,
                                    borderRadius: kb.borderRadiusMenuItem,
                                  ),
                                ),
                                const SizedBox(height: 8),
                                Container(
                                  height: 12,
                                  width: 180,
                                  decoration: BoxDecoration(
                                    color: kb.line,
                                    borderRadius: kb.borderRadiusMenuItem,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                    );
                  }
                  if (snapshot.data case final String value) {
                    return Container(
                      height: 250,
                      margin: const EdgeInsets.only(top: 8),
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: kb.paper,
                        borderRadius: kb.borderRadiusControl,
                        border: Border.all(color: kb.line),
                      ),
                      child: SingleChildScrollView(
                        child: SelectableText(
                          value,
                          style: kb.monoTextStyle(fontSize: 12, color: kb.fg),
                        ),
                      ),
                    );
                  }
                  return Align(
                    alignment: Alignment.centerLeft,
                    child: TextButton(
                      onPressed: () {
                        final source = _loadSource(sourceId);
                        setState(() {
                          _source = source;
                        });
                      },
                      child: Text(_source == null ? '查看完整源码' : '重新加载完整源码'),
                    ),
                  );
                },
              ),
          ],
        ),
      ),
    );
  }
}
