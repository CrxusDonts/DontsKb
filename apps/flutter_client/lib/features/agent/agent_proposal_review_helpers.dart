import 'dart:typed_data';

import '../../data/asset_service.dart';
import '../documents/document_content.dart';
import '../documents/document_version_comparison.dart';
import 'agent_proposal_artifact_report.dart';
import 'agent_protocol.dart';
import 'agent_workspace_cache.dart';

enum AgentProposalReviewSection { preview, difference }

/// Validates pending proposal artifact reports and preloads/verifies all
/// referenced assets in parallel batches. Returns an error message on failure,
/// or `null` when assets are ready (or the request became stale).
Future<({String? error, bool expandArtifacts, bool ready})>
verifyProposalPendingAssets({
  required Map<String, dynamic> detail,
  required List<Map<String, dynamic>> reports,
  required String? diagramBlockId,
  required AssetService assets,
  required AgentAssetMemoryCache cache,
  required Map<String, Uint8List> verifiedAssetBytes,
  required bool Function() isActive,
  required void Function() onStartVerifying,
}) async {
  if (reports.any(
    (report) =>
        !const {'ready', 'bound'}.contains(report['status']) ||
        report['sourceAssetId'] is! String ||
        (report['sourceAssetId'] as String).isEmpty,
  )) {
    return (
      error: '作品校验未通过，请检查下方附带作品后重新读取。',
      expandArtifacts: true,
      ready: false,
    );
  }
  final pages = {
    for (final report in reports)
      for (final page in agentList(report['pages'])) page['assetId'],
  };
  if (pages.any((id) => id is! String || id.isEmpty)) {
    return (error: '作品预览信息不完整，请重新读取提案。', expandArtifacts: true, ready: false);
  }
  final candidate = diagramBlockId == null
      ? detail['afterContent']
      : extractProposalDiagramDoc(detail['afterContent'], diagramBlockId);
  final ids = collectProposalAssetIds([candidate, detail['artifacts']])
      .toList();
  if (ids.isEmpty) {
    return (error: null, expandArtifacts: false, ready: true);
  }
  onStartVerifying();
  try {
    const batchSize = 4;
    for (var i = 0; i < ids.length; i += batchSize) {
      final batch = ids.sublist(i, (i + batchSize).clamp(0, ids.length));
      await Future.wait(
        batch.map((id) async {
          if (!isActive()) return;
          var bytes = cache.get(id);
          if (bytes == null) {
            bytes = await assets.read(id);
            if (bytes.isEmpty) throw StateError('附件为空');
            cache.put(id, bytes);
          }
          if (!isActive()) return;
          if (pages.contains(id)) {
            await verifyArtifactPage(bytes);
            verifiedAssetBytes[id] = bytes;
          }
        }),
      );
      if (!isActive()) {
        return (error: null, expandArtifacts: false, ready: false);
      }
    }
    return (error: null, expandArtifacts: false, ready: true);
  } catch (_) {
    return (
      error: '附件无法读取，请重新读取提案。',
      expandArtifacts: reports.isNotEmpty,
      ready: false,
    );
  }
}

({int added, int removed})? computeProposalDetailDiffCounts(
  Map<String, dynamic> detail, {
  List<VersionBlockChange>? cachedChanges,
}) {
  final changes = cachedChanges;
  if (changes != null) {
    var added = 0;
    var removed = 0;
    for (final change in changes) {
      if (change.after != null) added++;
      if (change.before != null) removed++;
    }
    if (added > 0 || removed > 0) return (added: added, removed: removed);
    return null;
  }
  final beforeText = (detail['beforeMarkdown'] as String? ?? '').trim();
  final afterText = (detail['afterMarkdown'] as String? ?? '').trim();
  if (beforeText == afterText) return null;
  final beforeLines = beforeText.isEmpty
      ? const <String>[]
      : beforeText.split(RegExp(r'\r?\n'));
  final afterLines = afterText.isEmpty
      ? const <String>[]
      : afterText.split(RegExp(r'\r?\n'));
  final beforeSet = beforeLines.toSet();
  final afterSet = afterLines.toSet();
  final added = afterLines.where((line) => !beforeSet.contains(line)).length;
  final removed = beforeLines.where((line) => !afterSet.contains(line)).length;
  if (added == 0 && removed == 0) {
    return (added: afterLines.length, removed: beforeLines.length);
  }
  return (added: added, removed: removed);
}

Map<String, dynamic>? extractProposalEditorDoc(Object? value) {
  final editor = agentMap(agentMap(value)['editor']);
  return editor['type'] == 'doc' ? editor : null;
}

Map<String, dynamic>? extractProposalDiagramDoc(Object? value, String blockId) {
  final document = extractEditorDoc(value);
  if (document == null) return null;
  Map<String, dynamic>? find(Map<String, dynamic> node) {
    if (node['type'] == 'diagram' &&
        agentMap(node['attrs'])['blockId'] == blockId) {
      return node;
    }
    for (final child in agentList(node['content'])) {
      if (find(child) case final match?) return match;
    }
    return null;
  }

  final block = find(document);
  return block == null
      ? null
      : {
          ...document,
          'content': [block],
        };
}

Set<String> collectProposalAssetIds(Object? value) {
  final ids = <String>{};
  void visit(Object? node) {
    if (node is List) {
      node.forEach(visit);
    } else if (node is Map) {
      for (final MapEntry(:key, :value) in node.entries) {
        if (key is String &&
            (key == 'assetId' || key.endsWith('AssetId')) &&
            value is String &&
            value.isNotEmpty) {
          ids.add(value);
        } else {
          visit(value);
        }
      }
    }
  }

  visit(value);
  return ids;
}

String formatProposalReceiptLabel(
  Map<String, dynamic> receipt, {
  required bool create,
  required bool mcp,
}) {
  if (mcp) return '已收到外部服务回执';
  final action = receipt['action'];
  if (action == 'system_action') return '已执行系统操作';
  final rev = receipt['revision'];
  final prefix = action == 'document_create' || create ? '已新建文章' : '已写入文章';
  return rev != null ? '$prefix · 第 $rev 版' : prefix;
}
