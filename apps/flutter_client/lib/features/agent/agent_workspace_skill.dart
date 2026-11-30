import 'dart:convert';

import 'package:file_selector/file_selector.dart';
// Shares Flutter Material primitives with the workbench.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';
import 'agent_skill_document.dart';
import 'agent_skill_import.dart';
import 'agent_ui_kit.dart';
import 'agent_workspace_data.dart';

bool canSaveWorkspaceSkill(Map<String, dynamic> item) {
  final size = item['size'];
  final digest = item['sha256'];
  return item['fileName'] == 'SKILL.md' &&
      item['assetId'] is String &&
      (item['assetId'] as String).isNotEmpty &&
      size is int &&
      size > 0 &&
      size <= maxSkillFileBytes &&
      digest is String &&
      RegExp(r'^[a-f0-9]{64}$', caseSensitive: false).hasMatch(digest);
}

Future<void> previewWorkspaceSkill(
  BuildContext context,
  AgentWorkspaceRepository repository,
  Map<String, dynamic> output,
) async {
  final currentSession = repository.api.sessionGuard();
  try {
    final bytes = await repository.asset(output);
    if (!context.mounted || !currentSession()) return;
    final text = utf8.decode(bytes);
    final fields = parseSkillFields(text);
    if (fields == null ||
        skillFieldError(fields) != null ||
        fields.body.trim().isEmpty ||
        text.contains('\u0000')) {
      throw const ApiException(message: 'SKILL.md 需要有效的名称、简介和流程正文。');
    }

    final confirmed = await showKbDialog<bool>(
      context: context,
      builder: (dialogContext) => ensureAgentShadTheme(
        dialogContext,
        child: AlertDialog(
          title: const Text('保存为个人技能'),
          content: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 480, maxHeight: 360),
            child: SingleChildScrollView(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text("SKILL.md · v${output['version']}"),
                  const SizedBox(height: 8),
                  Text(
                    fields.name,
                    style: const TextStyle(fontWeight: FontWeight.w600),
                  ),
                  Text(fields.description),
                  const SizedBox(height: 12),
                  SelectableText(text),
                ],
              ),
            ),
          ),
          actions: [
            ShadButton.ghost(
              onPressed: () => Navigator.pop(dialogContext, false),
              child: const Text('取消'),
            ),
            ShadButton(
              onPressed: () => Navigator.pop(dialogContext, true),
              child: const Text('确认保存'),
            ),
          ],
        ),
      ),
    );
    if (confirmed != true || !context.mounted || !currentSession()) return;

    final api = repository.api;
    try {
      await uploadAgentSkillFile(
        api,
        XFile.fromData(bytes, name: 'SKILL.md', path: 'SKILL.md'),
        sessionCurrent: currentSession,
      );
    } on ApiException catch (error) {
      if (error.code != 'operation_conflict' || !currentSession()) rethrow;
      final name = fields.name.trim();
      final existing =
          agentList(await api.get(agentSkillsPath, query: {'q': name}))
              .where(
                (skill) =>
                    skill['name'] == name && skill['sourceKind'] == 'upload_md',
              )
              .firstOrNull;
      if (!currentSession()) return;
      final id = existing?['id'];
      final detail = id is String
          ? agentMap(await api.get(agentSkillPath(id)))
          : null;
      if (detail?['skillMd'] != text || detail?['fileCount'] != 0) {
        throw const ApiException(message: '已存在同名技能，请为这套流程使用其他名称。');
      }
    }
    if (context.mounted && currentSession()) showKbToast(context, '已保存技能');
  } on Exception catch (error) {
    if (context.mounted && currentSession()) {
      final message = error is ApiException
          ? error.message
          : '读取或保存这版技能失败，请重试。';
      showKbToast(context, message, tone: KbStatusTone.danger);
    }
  }
}
