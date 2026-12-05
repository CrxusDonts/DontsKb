import 'dart:async';
import 'dart:convert';
import 'dart:ui' as ui;

// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/asset_service.dart';
import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';
import 'agent_workspace_cache.dart';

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

bool isArtifactReportInformationalWarning(Map<String, dynamic> warning) {
  return switch (warning['code']) {
    'HTML_EXTERNAL_RESOURCES_BLOCKED' || 'HTML_STRUCTURE_ONLY' => true,
    _ => false,
  };
}

bool artifactReportHasBlockingAlert(Map<String, dynamic> report) {
  final status = report['status'];
  final sourceAssetId = report['sourceAssetId'];
  if (!const {'ready', 'bound'}.contains(status) ||
      sourceAssetId is! String ||
      sourceAssetId.isEmpty ||
      agentList(report['issues']).isNotEmpty) {
    return true;
  }
  for (final warning in agentList(report['warnings'])) {
    if (!isArtifactReportInformationalWarning(warning)) return true;
  }
  return false;
}

class AgentProposalArtifactReport extends StatefulWidget {
  const AgentProposalArtifactReport({
    super.key,
    required this.report,
    required this.assets,
    required this.onResourceFailure,
    this.index,
    this.proposalStatus,
    this.cachedPages,
  });

  final Map<String, dynamic> report;
  final AssetService assets;
  final void Function(String key, bool failed) onResourceFailure;
  final int? index;
  final Object? proposalStatus;
  final Map<String, Uint8List>? cachedPages;

  @override
  State<AgentProposalArtifactReport> createState() =>
      _AgentProposalArtifactReportState();
}

class _AgentProposalArtifactReportState
    extends State<AgentProposalArtifactReport> {
  String? _page;
  Uint8List? _loadedBytes;
  bool _loadingImage = false;
  bool _imageFailed = false;
  int _imageRequest = 0;

  String? _loadedSource;
  bool _loadingSource = false;
  bool _sourceFailed = false;
  bool _sourceExpanded = false;
  bool _copiedSource = false;
  Timer? _copiedTimer;
  int _sourceRequest = 0;

  String? get _sourceId => widget.report['sourceAssetId'] as String?;
  List<Map<String, dynamic>> get _pages => agentList(widget.report['pages']);

  @override
  void initState() {
    super.initState();
    if (_pages.firstOrNull?['assetId'] case final String id) {
      final cached =
          widget.cachedPages?[id] ??
          AgentAssetMemoryCache.forApi(widget.assets.api).get(id);
      if (cached != null && cached.isNotEmpty) {
        _page = id;
        _loadedBytes = cached;
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) widget.onResourceFailure('page:$id', false);
        });
      } else {
        _selectPage(id);
      }
    }
  }

  @override
  void didUpdateWidget(covariant AgentProposalArtifactReport oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.report['artifactId'] != widget.report['artifactId'] ||
        oldWidget.report['artifactVersion'] !=
            widget.report['artifactVersion']) {
      _loadedSource = null;
      _loadingSource = false;
      _sourceFailed = false;
      _sourceExpanded = false;
      _copiedSource = false;
      final firstId = _pages.firstOrNull?['assetId'] as String?;
      if (firstId != null) {
        _selectPage(firstId);
      } else {
        _page = null;
        _loadedBytes = null;
        _loadingImage = false;
        _imageFailed = false;
      }
    } else if (_page != null &&
        _loadedBytes == null &&
        !_loadingImage &&
        widget.cachedPages?[_page!] != null) {
      final cached = widget.cachedPages![_page!]!;
      _loadedBytes = cached;
      _imageFailed = false;
    }
  }

  @override
  void dispose() {
    _copiedTimer?.cancel();
    super.dispose();
  }

  void _selectPage(String? id) {
    if (id == null) return;
    final cache = AgentAssetMemoryCache.forApi(widget.assets.api);
    final cached = widget.cachedPages?[id] ?? cache.get(id);
    if (cached != null && cached.isNotEmpty) {
      setState(() {
        _page = id;
        _loadedBytes = cached;
        _loadingImage = false;
        _imageFailed = false;
      });
      widget.onResourceFailure('page:$id', false);
      return;
    }
    final req = ++_imageRequest;
    setState(() {
      _page = id;
      _loadedBytes = null;
      _loadingImage = true;
      _imageFailed = false;
    });
    unawaited(_fetchImage(id, req));
  }

  Future<void> _fetchImage(String id, int req) async {
    try {
      final bytes = await widget.assets.read(id);
      await verifyArtifactPage(bytes);
      AgentAssetMemoryCache.forApi(widget.assets.api).put(id, bytes);
      if (!mounted || req != _imageRequest || _page != id) return;
      setState(() {
        _loadedBytes = bytes;
        _loadingImage = false;
        _imageFailed = false;
      });
      widget.onResourceFailure('page:$id', false);
    } catch (_) {
      if (!mounted || req != _imageRequest || _page != id) return;
      setState(() {
        _loadedBytes = null;
        _loadingImage = false;
        _imageFailed = true;
      });
      widget.onResourceFailure('page:$id', true);
    }
  }

  Future<void> _toggleSource() async {
    final id = _sourceId;
    if (id == null) return;
    if (_sourceExpanded) {
      setState(() => _sourceExpanded = false);
      return;
    }
    if (_loadedSource != null) {
      setState(() => _sourceExpanded = true);
      return;
    }
    final req = ++_sourceRequest;
    setState(() {
      _loadingSource = true;
      _sourceFailed = false;
    });
    try {
      final bytes = await widget.assets.readWithLimit(id, 5 * 1024 * 1024);
      if (bytes.isEmpty) throw const FormatException('源码为空');
      final source = utf8.decode(bytes);
      if (!mounted || req != _sourceRequest) return;
      setState(() {
        _loadedSource = source;
        _loadingSource = false;
        _sourceFailed = false;
        _sourceExpanded = true;
      });
      widget.onResourceFailure('source:$id', false);
    } catch (_) {
      if (!mounted || req != _sourceRequest) return;
      setState(() {
        _loadingSource = false;
        _sourceFailed = true;
      });
      widget.onResourceFailure('source:$id', true);
    }
  }

  Future<void> _copySource() async {
    final text = _loadedSource;
    if (text == null) return;
    try {
      await Clipboard.setData(ClipboardData(text: text));
      if (!mounted) return;
      _copiedTimer?.cancel();
      setState(() => _copiedSource = true);
      _copiedTimer = Timer(const Duration(seconds: 2), () {
        if (mounted) setState(() => _copiedSource = false);
      });
    } catch (_) {
      // Clipboard may be unavailable in restricted sandboxes.
    }
  }

  @override
  Widget build(BuildContext context) {
    final report = widget.report;
    final sourceId = _sourceId;
    final page = _page;
    final kb = context.kb;
    final kindTitle = switch (report['kind']) {
      'drawio' => 'Draw.io 图源',
      'mermaid' => 'Mermaid 图形',
      'html' => 'HTML 作品',
      _ => '附带作品',
    };
    final title = widget.index != null && widget.index! > 0
        ? '#${widget.index} $kindTitle'
        : kindTitle;
    final status = report['status'];
    final healthy = const {'ready', 'bound'}.contains(status);
    final applied = widget.proposalStatus == 'applied';
    final statusMeta = switch (status) {
      'preparing' => (label: '准备中', tone: KbStatusTone.warning),
      'needs_correction' => (label: '需修正', tone: KbStatusTone.danger),
      'repair_stopped' => (label: '已停止修复', tone: KbStatusTone.danger),
      'unavailable' => (label: '无法读取', tone: KbStatusTone.danger),
      'ready' || 'bound' => (label: '已就绪', tone: KbStatusTone.success),
      _ => (label: '待核实', tone: KbStatusTone.warning),
    };
    final warnings = agentList(report['warnings']);
    final blockingWarnings = warnings
        .where((w) => !isArtifactReportInformationalWarning(w))
        .toList();
    final infoWarnings = applied
        ? const <Map<String, dynamic>>[]
        : warnings.where(isArtifactReportInformationalWarning).toList();
    final issues = agentList(report['issues']);

    return Container(
      decoration: BoxDecoration(
        color: kb.surface,
        borderRadius: kb.borderRadiusTile,
        border: Border.all(
          color: issues.isNotEmpty || !healthy
              ? kb.danger.withValues(alpha: 0.35)
              : kb.line,
        ),
      ),
      padding: const EdgeInsets.all(12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Icon(
                switch (report['kind']) {
                  'html' => LucideIcons.codeXml,
                  'drawio' => LucideIcons.workflow,
                  'mermaid' => LucideIcons.gitFork,
                  _ => LucideIcons.layers,
                },
                size: 14,
                color: kb.fgMuted,
              ),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                    color: kb.fg,
                  ),
                ),
              ),
              if (!healthy || !applied)
                KbStatusPill(
                  label: statusMeta.label,
                  tone: statusMeta.tone,
                  showDot: !healthy,
                ),
            ],
          ),
          for (final issue in issues)
            Container(
              margin: const EdgeInsets.only(top: 8),
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
              decoration: BoxDecoration(
                color: kb.dangerTint,
                borderRadius: kb.borderRadiusRibbon,
              ),
              child: Text(
                '${issue['path'] ?? ''}：${issue['message'] ?? ''}',
                style: kb.uiTextStyle(fontSize: 12, color: kb.danger),
              ),
            ),
          for (final warning in blockingWarnings)
            if (warning['desc'] case final String desc)
              Container(
                margin: const EdgeInsets.only(top: 8),
                padding: const EdgeInsets.symmetric(
                  horizontal: 10,
                  vertical: 7,
                ),
                decoration: BoxDecoration(
                  color: kb.warningTint,
                  borderRadius: kb.borderRadiusRibbon,
                ),
                child: Text(
                  desc,
                  style: kb.uiTextStyle(fontSize: 12, color: kb.warning),
                ),
              ),
          for (final warning in infoWarnings)
            if (warning['desc'] case final String desc)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Row(
                  children: [
                    Icon(LucideIcons.shield, size: 12, color: kb.fgFaint),
                    const SizedBox(width: 5),
                    Expanded(
                      child: Text(
                        desc,
                        style: kb.uiTextStyle(
                          fontSize: 11.5,
                          color: kb.fgMuted,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
          if (page != null) ...[
            if (_pages.length > 1) ...[
              const SizedBox(height: 8),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: [
                  for (var i = 0; i < _pages.length; i++)
                    if (_pages[i]['assetId'] case final String pageId)
                      GestureDetector(
                        onTap: () => _selectPage(pageId),
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 8,
                            vertical: 4,
                          ),
                          decoration: BoxDecoration(
                            color: page == pageId
                                ? kb.subtle
                                : Colors.transparent,
                            borderRadius: kb.borderRadiusMenuItem,
                            border: Border.all(
                              color: page == pageId ? kb.lineStrong : kb.line,
                            ),
                          ),
                          child: Text(
                            '${_pages[i]['name'] ?? '第 ${i + 1} 页'}',
                            style: kb.uiTextStyle(
                              fontSize: 11.5,
                              fontWeight: page == pageId
                                  ? FontWeight.w600
                                  : FontWeight.w400,
                              color: page == pageId ? kb.fg : kb.fgMuted,
                            ),
                          ),
                        ),
                      ),
                ],
              ),
            ],
            const SizedBox(height: 8),
            _buildImagePreview(context, kb, page),
          ],
          if (sourceId != null) ...[
            const SizedBox(height: 8),
            Row(
              children: [
                ShadButton.outline(
                  size: ShadButtonSize.sm,
                  onPressed: _loadingSource ? null : _toggleSource,
                  leading: _loadingSource
                      ? KbSpinner(size: 12, color: kb.fgMuted)
                      : Icon(
                          _sourceExpanded
                              ? LucideIcons.chevronUp
                              : LucideIcons.code,
                          size: 13,
                        ),
                  child: Text(
                    _loadingSource
                        ? '正在加载源码…'
                        : _sourceFailed
                        ? '重新加载完整源码'
                        : _sourceExpanded
                        ? '收起源码'
                        : '查看完整源码',
                  ),
                ),
                if (_loadedSource != null) ...[
                  const SizedBox(width: 6),
                  ShadButton.ghost(
                    size: ShadButtonSize.sm,
                    onPressed: _copySource,
                    leading: Icon(
                      _copiedSource ? LucideIcons.check : LucideIcons.copy,
                      size: 13,
                      color: _copiedSource ? kb.success : kb.fgMuted,
                    ),
                    child: Text(
                      _copiedSource ? '已复制' : '复制',
                      style: kb.uiTextStyle(
                        fontSize: 12,
                        color: _copiedSource ? kb.success : kb.fgMuted,
                      ),
                    ),
                  ),
                ],
              ],
            ),
            if (_sourceFailed)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Text(
                  '无法加载完整源码，请重试。',
                  style: kb.uiTextStyle(fontSize: 12, color: kb.danger),
                ),
              ),
            if (_sourceExpanded && _loadedSource != null)
              Container(
                height: 220,
                margin: const EdgeInsets.only(top: 8),
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: kb.well.withValues(alpha: 0.45),
                  borderRadius: kb.borderRadiusRibbon,
                  border: Border.all(color: kb.hairline, width: 0.5),
                ),
                child: SingleChildScrollView(
                  child: SelectableText(
                    _loadedSource!,
                    style: kb.monoTextStyle(fontSize: 12, color: kb.fg),
                  ),
                ),
              ),
          ],
        ],
      ),
    );
  }

  Widget _buildImagePreview(BuildContext context, KbTokens kb, String page) {
    if (_loadingImage) {
      return Semantics(
        label: '正在加载预览',
        child: ExcludeSemantics(
          child: KbSkeleton(
            enabled: true,
            child: Container(
              height: 140,
              decoration: BoxDecoration(
                color: kb.well,
                borderRadius: kb.borderRadiusRibbon,
              ),
            ),
          ),
        ),
      );
    }
    final bytes = _loadedBytes;
    if (_imageFailed || bytes == null) {
      return Row(
        children: [
          Icon(LucideIcons.imageOff, size: 14, color: kb.danger),
          const SizedBox(width: 6),
          Expanded(
            child: Text(
              '预览加载失败，请重试',
              style: kb.uiTextStyle(fontSize: 12, color: kb.danger),
            ),
          ),
          ShadButton.outline(
            size: ShadButtonSize.sm,
            onPressed: () => _selectPage(page),
            child: const Text('重新加载预览'),
          ),
        ],
      );
    }
    return Container(
      decoration: BoxDecoration(
        color: kb.readingSurfaceSolid,
        borderRadius: kb.borderRadiusTile,
        border: Border.all(color: kb.hairline, width: 0.5),
      ),
      clipBehavior: Clip.antiAlias,
      padding: const EdgeInsets.all(6),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxHeight: 280),
        child: Image.memory(
          bytes,
          fit: BoxFit.contain,
          cacheWidth: 900,
          errorBuilder: (context, _, _) {
            WidgetsBinding.instance.addPostFrameCallback((_) {
              if (mounted && page == _page && !_imageFailed) {
                setState(() => _imageFailed = true);
                widget.onResourceFailure('page:$page', true);
              }
            });
            return Row(
              children: [
                Text(
                  '无法解码预览图',
                  style: kb.uiTextStyle(fontSize: 12, color: kb.danger),
                ),
                const SizedBox(width: 8),
                ShadButton.outline(
                  size: ShadButtonSize.sm,
                  onPressed: () => _selectPage(page),
                  child: const Text('重新加载预览'),
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}
