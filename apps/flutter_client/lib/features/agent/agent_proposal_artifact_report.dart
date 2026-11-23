import 'dart:convert';
import 'dart:typed_data';
import 'dart:ui' as ui;

// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../data/asset_service.dart';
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
    final theme = Theme.of(context);
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(switch (report['kind']) {
              'drawio' => 'Draw.io 完整图源',
              'mermaid' => 'Mermaid 图形',
              'html' => 'HTML 作品',
              _ => '作品',
            }, style: theme.textTheme.titleSmall),
            Text(
              '校验状态 · ${const {'preparing': '准备中', 'needs_correction': '需修正', 'ready': '就绪', 'bound': '已绑定', 'repair_stopped': '已停止修复', 'unavailable': '无法读取'}[report['status']] ?? '待核实'}',
            ),
            for (final warning in agentList(report['warnings']))
              if (warning['desc'] case final String desc) Text(desc),
            for (final issue in agentList(report['issues']))
              Text(
                '${issue['path'] ?? ''}：${issue['message'] ?? ''}',
                style: TextStyle(color: theme.colorScheme.error),
              ),
            if (page != null) ...[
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
                    return const Text('正在加载预览…');
                  }
                  final bytes = snapshot.data;
                  if (bytes == null) {
                    return TextButton(
                      onPressed: () => _selectPage(page),
                      child: const Text('重新加载预览'),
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
                        return TextButton(
                          onPressed: () => _selectPage(page),
                          child: const Text('重新加载预览'),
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
                    return const Text('正在加载源码…');
                  }
                  if (snapshot.data case final String value) {
                    return SizedBox(
                      height: 250,
                      child: SingleChildScrollView(
                        child: SelectableText(
                          value,
                          style: const TextStyle(fontFamily: 'monospace'),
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
