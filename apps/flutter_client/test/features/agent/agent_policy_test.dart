import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_policy.dart';

class PolicyApi extends ApiClient {
  PolicyApi() : super(origin: Uri.parse('https://kb.invalid'));
  final calls = <({String method, String path, Map<String, dynamic>? body})>[];
  bool loseFirst = false;
  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    calls.add((method: 'GET', path: path, body: null));
    if (path.endsWith('execution-settings')) {
      return {
        'revision': 4,
        'requested': {
          'activeMillis': 60000,
          'modelRequests': 2,
          'toolCalls': 3,
          'outputTokens': 16384,
        },
        'effective': {
          'activeMillis': 60000,
          'modelRequests': 2,
          'toolCalls': 3,
          'outputTokens': 16384,
        },
        'deploymentBounds': {
          'activeMillis': 120000,
          'modelRequests': 5,
          'toolCalls': 6,
          'outputTokens': 32768,
        },
        'limitedFields': [],
      };
    }
    return <Object>[];
  }

  @override
  Future<Object?> put(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    calls.add((
      method: 'PUT',
      path: path,
      body: Map<String, dynamic>.from(data as Map),
    ));
    if (loseFirst) {
      loseFirst = false;
      throw const ApiException(message: 'offline');
    }
    return {
      'revision': 5,
      'requested': data['requested'],
      'effective': (data)['requested'],
      'deploymentBounds': {
        'activeMillis': 120000,
        'modelRequests': 5,
        'toolCalls': 6,
        'outputTokens': 32768,
      },
      'limitedFields': [],
    };
  }

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    calls.add((
      method: 'POST',
      path: path,
      body: Map<String, dynamic>.from(data as Map),
    ));
    return null;
  }

  @override
  Future<Object?> delete(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    calls.add((method: 'DELETE', path: path, body: null));
    return null;
  }
}

void main() {
  test('budget mutation uses revision and retains identical operation after unknown response', () async {
    final api = PolicyApi();
    final policy = AgentPolicyController(api, conversationId: 'c');
    await policy.loadBudget();
    api.loseFirst = true;
    final requested = {
      'activeMillis': 60000,
      'modelRequests': 4,
      'toolCalls': 3,
      'outputTokens': 16384,
    };
    expect(await policy.saveBudget(requested), isFalse);
    expect(await policy.saveBudget(requested), isTrue);
    final writes = api.calls.where((c) => c.method == 'PUT').toList();
    expect(writes[0].body, writes[1].body);
    expect(writes[0].body!['baseRevision'], 4);
    expect(writes[0].body!['requested'], requested);
    policy.dispose();
  });
  test('capture grant scoped to conversation and revoke exact grant', () async {
    final api = PolicyApi();
    final policy = AgentPolicyController(api, conversationId: 'c');
    await policy.loadGrants();
    expect(await policy.grant(), isTrue);
    await policy.revoke('g');
    final grant = api.calls.firstWhere((c) => c.method == 'POST');
    expect(grant.path, '/api/v1/agent/conversations/c/capture-grants');
    expect(grant.body!['seconds'], 3600);
    expect(
      api.calls.any(
        (c) =>
            c.method == 'DELETE' && c.path == '/api/v1/agent/capture-grants/g',
      ),
      isTrue,
    );
    policy.dispose();
  });
}
