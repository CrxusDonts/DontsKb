import '../../data/api_client.dart';
import 'agent_protocol.dart';

const agentModelProfilesPath = '/api/v1/agent/model-profiles';

String agentModelProfilePath(String id) =>
    '$agentModelProfilesPath/${Uri.encodeComponent(id)}';

class AgentModelCatalog {
  const AgentModelCatalog({
    required this.items,
    required this.revision,
    required this.defaultProfileId,
  });

  final List<Map<String, dynamic>> items;
  final int revision;
  final String? defaultProfileId;

  Map<String, Object?> selection(Map<String, dynamic> profile) => {
    'source': 'personal',
    'profileId': profile['id'],
    'expectedModelVersion': profile['configurationVersionId'],
    'expectedRevision': profile['revision'],
    'catalogRevision': revision,
  };
}

Future<AgentModelCatalog> readAgentModelCatalog(ApiClient api) async {
  final first = agentMap(
    await api.get(agentModelProfilesPath, query: {'limit': 20}),
  );
  final revision = first['revision'];
  if (revision is! int) throw const FormatException('模型目录响应无效。');
  final items = agentList(first['items']);
  final seen = <String>{};
  var cursor = first['nextCursor'];
  while (cursor is String && cursor.isNotEmpty) {
    if (!seen.add(cursor)) throw const FormatException('模型目录游标无效。');
    final page = agentMap(
      await api.get(
        agentModelProfilesPath,
        query: {'limit': 20, 'cursor': cursor},
      ),
    );
    if (page['revision'] != revision ||
        page['defaultSource'] != first['defaultSource'] ||
        page['defaultProfileId'] != first['defaultProfileId']) {
      throw const ApiException(message: '模型目录已变化，请重新读取。');
    }
    items.addAll(agentList(page['items']));
    cursor = page['nextCursor'];
  }
  return AgentModelCatalog(
    items: items,
    revision: revision,
    defaultProfileId: first['defaultSource'] == 'personal'
        ? first['defaultProfileId'] as String?
        : null,
  );
}

Map<String, Object?> agentModelProfileBody(Map<String, dynamic>? profile) {
  final options = agentMap(profile?['options']);
  return {
    'baseRevision': profile?['revision'] ?? 0,
    'name': profile?['name'] ?? '',
    'baseUrl': profile?['baseUrl'] ?? '',
    'modelName': profile?['modelName'] ?? '',
    'apiKey': null,
    'enabled': profile?['enabled'] ?? true,
    'reasoningSummary': profile?['reasoningSummary'] ?? false,
    'reasoningEffort': options['reasoningEffort'],
    'maxOutputTokens': options['maxOutputTokens'] ?? 16384,
    'requestTimeoutSeconds': options['requestTimeoutSeconds'] ?? 180,
    'supportedEfforts': profile?['supportedEfforts'] ?? const <String>[],
    'supportsVision': profile?['supportsVision'],
  };
}

bool agentModelMutationRejected(ApiException error) =>
    error.code != 'operation_conflict' &&
    error.code != 'invalid_response' &&
    (error.statusCode ?? 0) >= 400 &&
    (error.statusCode ?? 0) < 500;
