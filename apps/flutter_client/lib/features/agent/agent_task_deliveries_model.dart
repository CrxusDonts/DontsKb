import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';
import 'agent_workspace_data.dart';

Map<String, dynamic>? appliedArticleRef(Map<String, dynamic> proposal) {
  final receipt = agentMap(proposal['receipt']);
  if (proposal['status'] != 'applied' ||
      !const {'document_edit', 'document_create'}.contains(proposal['kind']) ||
      receipt['action'] != proposal['kind'] ||
      receipt['operationId'] is! String ||
      (receipt['operationId'] as String).isEmpty ||
      (proposal['kind'] == 'document_edit' &&
          proposal['targetId'] != receipt['targetId'])) {
    return null;
  }
  if (receipt case {'targetId': final String id, 'revision': final int revision}
      when id.isNotEmpty && revision > 0) {
    return {'refType': 'document', 'documentId': id, 'revision': revision};
  }
  return null;
}

typedef AgentTaskFile = ({
  Map<String, dynamic>? output,
  Map<String, dynamic>? ref,
  String name,
  int? version,
  String? status,
  bool requiredDelivered,
});

class AgentTaskDeliveries {
  const AgentTaskDeliveries._({
    required this.files,
    required this.secondaryFiles,
    required this.primaryFile,
    required this.workRefs,
    required this.gapMessage,
    required this.canResume,
    required this.gapIsDanger,
  });

  factory AgentTaskDeliveries.fromTask(Map<String, dynamic> task) {
    final status = task['status'];
    final showGaps = const {
      'blocked',
      'cancelled',
      'completed',
    }.contains(status);
    final rawDeliveries = agentList(task['deliveries']);
    final proposals = agentList(task['proposals']);
    final applied = [
      for (final proposal in proposals)
        if (appliedArticleRef(proposal) case final ref?)
          (
            kind: proposal['kind'],
            operation: agentMap(proposal['receipt'])['operationId'],
            ref: agentWorkRefKey(ref),
            deliveryId: proposal['deliveryId'],
          ),
    ];
    final explicitOutputs = <AgentTaskFile>[];
    final backgroundOutputs = <AgentTaskFile>[];
    final workRefs = <Map<String, dynamic>>[];
    final consumed = <Map<String, dynamic>>{};
    final referencedFiles = <(String, String?), AgentTaskFile>{};
    for (final output in agentList(
      task['workspaceOutputs'],
    ).where(isWorkspaceDeliverable)) {
      final version = output['version'] as int?;
      final matches = rawDeliveries.where(
        (d) => workspaceOutputMatchesDelivery(output, task['id'], d),
      );
      consumed.addAll(matches);
      final deliveryStatus = matches.any((d) => d['status'] == 'delivered')
          ? 'delivered'
          : matches.any((d) => d['status'] == 'draft')
          ? 'draft'
          : null;
      final file = (
        output: output,
        ref: null,
        name: '${output['fileName'] ?? output['relativePath'] ?? '产物文件'}',
        version: version,
        status: deliveryStatus,
        requiredDelivered: matches.any(
          (d) => d['required'] == true && d['status'] == 'delivered',
        ),
      );
      final isExplicit =
          output['sourceKind'] == 'explicit' || deliveryStatus != null;
      if (isExplicit) {
        explicitOutputs.add(file);
      } else {
        backgroundOutputs.add(file);
      }
    }
    for (final delivery in rawDeliveries) {
      if (consumed.contains(delivery) ||
          !const {'draft', 'delivered'}.contains(delivery['status'])) {
        continue;
      }
      final ref = agentMap(delivery['ref']);
      if (ref.isEmpty) continue;
      if (ref['refType'] == 'output' && delivery['kind'] == 'output') {
        final key = agentWorkRefKey(ref);
        if (key == null) continue;
        final versionKey = (key, ref['sha256'] as String?);
        final previous = referencedFiles[versionKey];
        if (previous?.requiredDelivered == true ||
            (previous?.status == 'delivered' &&
                delivery['status'] != 'delivered')) {
          continue;
        }
        final path = ref['relativePath'] as String?;
        referencedFiles[versionKey] = (
          output: null,
          ref: ref,
          name: path != null && path.isNotEmpty
              ? path.split('/').last
              : '${delivery['label'] ?? '产物文件'}',
          version: ref['version'] as int?,
          status: delivery['status'] as String?,
          requiredDelivered:
              delivery['required'] == true && delivery['status'] == 'delivered',
        );
      } else if (delivery['status'] != 'delivered' ||
          !applied.any(
            (p) =>
                p.kind == delivery['kind'] &&
                p.operation == delivery['receiptOperationId'] &&
                p.ref == agentWorkRefKey(ref) &&
                (p.deliveryId == null ||
                    delivery['deliveryId'] == null ||
                    p.deliveryId == delivery['deliveryId']),
          )) {
        workRefs.add(delivery);
      }
    }
    final hasPrimaryDelivery =
        applied.isNotEmpty ||
        proposals.any(
          (p) =>
              const {'document_create', 'document_edit'}.contains(p['kind']) &&
              const {'pending', 'executing', 'unknown'}.contains(p['status']),
        ) ||
        workRefs.isNotEmpty;
    final hasExplicitOutputs =
        explicitOutputs.isNotEmpty || referencedFiles.isNotEmpty;
    final files = <AgentTaskFile>[];
    final secondaryFiles = <AgentTaskFile>[];
    if (hasExplicitOutputs) {
      files
        ..addAll(explicitOutputs)
        ..addAll(referencedFiles.values);
      secondaryFiles.addAll(backgroundOutputs);
    } else if (hasPrimaryDelivery) {
      secondaryFiles.addAll(backgroundOutputs);
    } else {
      files.addAll(backgroundOutputs);
    }
    final primary = hasPrimaryDelivery
        ? null
        : files.length == 1 &&
              (files.single.output != null || secondaryFiles.isEmpty)
        ? files.single
        : files
              .where((f) => f.requiredDelivered && f.output != null)
              .singleOrNull;
    if (primary != null) files.remove(primary);
    final blockerCode = agentTaskBlockerCode(task);
    final stopped =
        status == 'cancelled' ||
        (status == 'blocked' && blockerCode == 'execution_stopped');
    final gapDeliveries = showGaps
        ? rawDeliveries.where((item) {
            if (stopped &&
                item['kind'] == 'answer' &&
                const {'pending', 'incomplete'}.contains(item['status'])) {
              return false;
            }
            return item['required'] == true &&
                const {
                  'pending',
                  'draft',
                  'incomplete',
                  'failed',
                  'unknown',
                }.contains(item['status']);
          }).toList()
        : <Map<String, dynamic>>[];
    final requiresVerification =
        blockerCode == 'external_outcome_unknown' ||
        rawDeliveries.any((item) => item['status'] == 'unknown');
    final gapBannerMessage = showGaps
        ? _buildGapBannerMessage(
            gapDeliveries,
            task,
            status == 'completed' ? null : blockerCode,
            stopped,
            requiresVerification,
            status == 'blocked' && blockerCode == 'model_request_timeout'
                ? _editProgressSummary(agentMap(task['editProgress']))
                : null,
          )
        : null;
    return AgentTaskDeliveries._(
      files: files,
      secondaryFiles: secondaryFiles,
      primaryFile: primary,
      workRefs: workRefs,
      gapMessage: gapBannerMessage,
      canResume:
          status == 'blocked' &&
          !requiresVerification &&
          task['canResume'] == true,
      gapIsDanger:
          requiresVerification ||
          (status == 'blocked' && blockerCode == 'model_execution_failed') ||
          gapDeliveries.any((delivery) => delivery['status'] == 'failed'),
    );
  }

  final List<AgentTaskFile> files;
  final List<AgentTaskFile> secondaryFiles;
  final AgentTaskFile? primaryFile;
  final List<Map<String, dynamic>> workRefs;
  final String? gapMessage;
  final bool canResume;
  final bool gapIsDanger;

  bool get hasOpenable =>
      files.isNotEmpty ||
      secondaryFiles.isNotEmpty ||
      primaryFile != null ||
      workRefs.isNotEmpty;

  static String? _editProgressSummary(Map<String, dynamic> progress) {
    final saved = progress['savedSegments'];
    if (saved is! int || saved < 0) return null;
    final summary = StringBuffer();
    if (saved == 0) {
      summary.write(
        progress['readBeforeSave'] == true
            ? '本次已读取文章，尚无文章修改的保存回执'
            : '当前编辑目标尚无分段保存回执',
      );
    } else {
      summary.write('已保存 $saved 段');
      if (progress['lastSavedLabel'] case final String label
          when label.isNotEmpty) {
        summary.write('，最近保存「$label」');
      }
      if (progress['lastSavedRevision'] case final int revision) {
        summary.write('（版本 $revision）');
      }
    }
    summary.write('。');
    if (progress['nextSegmentLabel'] case final String next
        when next.isNotEmpty) {
      final lastDocument = progress['documentId'];
      final nextDocument = progress['nextDocumentId'];
      final anotherDocument =
          lastDocument is String &&
          lastDocument.isNotEmpty &&
          nextDocument is String &&
          nextDocument.isNotEmpty &&
          nextDocument != lastDocument;
      summary.write('${anotherDocument ? '另一篇文章的下一段' : '下一段'}是「$next」。');
    }
    return summary.toString();
  }

  static String? _buildGapBannerMessage(
    List<Map<String, dynamic>> gapDeliveries,
    Map<String, dynamic> task,
    String? blockerCode,
    bool stopped,
    bool requiresVerification,
    String? editProgress,
  ) {
    String? headline;
    if (stopped) {
      final hasAnswer =
          kbNonEmptyString(task['answer']) != null ||
          kbNonEmptyString(task['currentText']) != null ||
          agentList(agentMap(task['messageHistory'])['items'])
              .any((item) => kbNonEmptyString(item['text']) != null);
      headline = hasAnswer ? '已停止 · 已保留生成的回答' : '已停止 · 尚未生成回答';
    } else if (task['status'] != 'completed') {
      final message = kbNonEmptyString(task['blockerMessage']);
      if (message != null || blockerCode != null) {
        headline = agentBlockerLabel(blockerCode, serverMessage: message);
      }
    }
    if (gapDeliveries.isEmpty && headline == null && !requiresVerification) {
      return null;
    }
    final lines = [
      ?headline,
      if (requiresVerification && (stopped || headline == null))
        agentBlockerLabel('external_outcome_unknown'),
      ?editProgress,
      for (final item in gapDeliveries)
        () {
          final label = '${item['label'] ?? '交付项'}';
          final state = stopped && item['status'] == 'pending'
              ? 'incomplete'
              : item['status'];
          final status = agentDeliveryStatusMeta(state).label;
          final code = item['reason'];
          final reason =
              item['kind'] == 'answer' && code == 'model_output_incomplete'
              ? null
              : agentKnownBlockerLabel(code);
          return '• $label（$status）${reason != null && reason != headline ? '：$reason' : ''}';
        }(),
    ];
    return lines.join('\n');
  }
}
