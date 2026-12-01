import 'package:dio/dio.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_controller.dart';
import 'package:dontskb_client/features/agent/agent_mcp_access_card.dart';
import 'package:dontskb_client/features/agent/agent_mcp_connection_form.dart';
import 'package:dontskb_client/features/agent/agent_proposal_review.dart';
import 'package:dontskb_client/features/agent/agent_ui_kit.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

class McpApi extends ApiClient {
  McpApi()
    : super(origin: Uri.parse('http://localhost'), bearer: () => 'session');

  final calls = <String>[];
  final payloads = <Map<String, dynamic>>[];
  bool authorized = false;
  bool probed = false;
  bool unknownOnce = false;
  String status = 'pending';
  Map<String, dynamic> get proposal => {
    'id': 'proposal-a',
    'kind': 'mcp_access',
    'taskId': 'original-task',
    'goalRevision': 2,
    'digest': 'verified-digest',
    'status': status,
    if (status == 'applied') 'receipt': {'targetId': 'grant-a'},
  };

  Map<String, dynamic> get connection => {
    'id': 'github-a',
    'profile': 'github',
    'name': '工作 GitHub',
    'authMode': 'oauth',
    'authorizationStatus': authorized ? 'authorized' : 'pending',
    if (probed) 'testedAt': '2026-12-01T15:00:00Z',
  };

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    calls.add('GET $path');
    if (path == '/api/v1/agent/connection-options') {
      return [
        {'profile': 'github', 'oauthAvailable': true},
      ];
    }
    if (path == agentMcpConnectionsPath) return [connection];
    if (path.startsWith('/api/v1/agent/operations/')) return proposal;
    return {
      'proposal': proposal,
      'mcpAccess': {
        'service': 'github',
        'reason': '读取发布记录',
        'suggestedResource': 'acme/docs',
      },
    };
  }

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    calls.add('POST $path');
    if (path.endsWith('/oauth/start')) {
      return {
        'authorizationUrl': 'https://github.example/authorize',
        'expiresAt': '9999-01-01T00:00:00Z',
      };
    }
    if (path.endsWith('/probe')) {
      probed = true;
      return connection;
    }
    if (path == agentMcpConnectionsPath) return connection;
    payloads.add(Map<String, dynamic>.of(data as Map<String, dynamic>));
    if (unknownOnce) {
      unknownOnce = false;
      throw const ApiException(message: '连接中断');
    }
    status = path.endsWith('/reject') ? 'rejected' : 'applied';
    return proposal;
  }
}

Future<void> showCard(WidgetTester tester, McpApi api) async {
  final controller = AgentController(api);
  addTearDown(controller.dispose);
  await tester.pumpWidget(
    MaterialApp(
      home: Scaffold(
        body: Builder(
          builder: (context) => ensureAgentShadTheme(
            context,
            child: AgentMcpAccessCard(
              controller: controller,
              proposal: api.proposal,
            ),
          ),
        ),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  testWidgets(
    'standard MCP receipt displays the returned result and unknown cannot dispatch',
    (tester) async {
      final api = McpApi();
      final controller = AgentController(api);
      addTearDown(controller.dispose);
      Future<void> showReview(String state) async {
        final proposal = {
          'id': 'external-write',
          'kind': 'mcp_action',
          'status': state,
          'digest': 'verified-digest',
          if (state == 'applied')
            'receipt': {
              'action': 'mcp_action',
              'targetId': 'write-a',
              'revision': 0,
              'externalResult': {
                'text': ['Issue 已创建'],
                'structuredContent': {'number': 42},
                'resources': [
                  {'uri': 'https://example.test/issues/42', 'name': 'Issue 42'},
                ],
              },
            },
        };
        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: AgentProposalReview(
                key: ValueKey(state),
                controller: controller,
                proposal: proposal,
                initialDetail: {
                  'proposal': proposal,
                  'beforeTitle': 'GitHub / issue_write',
                  'afterMarkdown': '{"owner":"acme","repo":"docs"}',
                },
                isScopeCurrent: () => true,
                onClose: () {},
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
      }

      await showReview('applied');
      expect(find.text('已收到外部服务回执'), findsOneWidget);
      expect(find.text('Issue 已创建'), findsOneWidget);
      expect(find.textContaining('Issue 42'), findsOneWidget);
      await showReview('unknown');
      expect(find.text('请到外部服务核对结果。'), findsOneWidget);
      expect(find.text('请求服务端对账'), findsNothing);
      expect(find.text('重试原操作'), findsNothing);
      expect(api.calls.where((call) => call.startsWith('POST')), isEmpty);
    },
  );

  testWidgets(
    'explicit repo approval targets the original proposal and retries the same decision',
    (tester) async {
      final api = McpApi()
        ..authorized = true
        ..probed = true
        ..unknownOnce = true;
      await showCard(tester, api);
      expect(api.payloads, isEmpty);
      expect(find.text('acme/docs'), findsOneWidget);
      await tester.enterText(find.byType(TextField), 'acme/other');
      await tester.tap(find.text('授权并继续'));
      await tester.pumpAndSettle();
      expect(find.text('重试原决定'), findsOneWidget);
      await tester.tap(find.text('重试原决定'));
      await tester.pumpAndSettle();
      expect(api.payloads, hasLength(2));
      expect(api.payloads.first, api.payloads.last);
      expect(api.payloads.first, containsPair('resource', 'acme/other'));
      expect(api.payloads.first, containsPair('connectionId', 'github-a'));
      expect(api.payloads.first, containsPair('digest', 'verified-digest'));
      expect(
        api.calls.where((call) => call.startsWith('POST')),
        everyElement('POST /api/v1/agent/proposals/proposal-a/authorize-mcp'),
      );
      expect(find.text('已授权，原任务继续执行。'), findsOneWidget);
    },
  );

  testWidgets(
    'reject resumes the original proposal without requesting connection',
    (tester) async {
      final api = McpApi();
      await showCard(tester, api);
      await tester.tap(find.text('拒绝'));
      await tester.pumpAndSettle();
      expect(api.payloads.single.containsKey('resource'), isFalse);
      expect(api.calls.where((call) => call.startsWith('POST')), [
        'POST /api/v1/agent/proposals/proposal-a/reject',
      ]);
      expect(find.text('已拒绝，原任务继续执行。'), findsOneWidget);
    },
  );

  testWidgets(
    'OAuth launches externally and probes only after the provider authorizes',
    (tester) async {
      final api = McpApi();
      final opened = <String>[];
      Map<String, dynamic>? selected;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: Builder(
              builder: (context) => TextButton(
                onPressed: () async {
                  selected = await showDialog<Map<String, dynamic>>(
                    context: context,
                    builder: (_) => AgentMcpConnectionForm(
                      api: api,
                      openAuthorization: (url) async {
                        opened.add(url);
                        return true;
                      },
                    ),
                  );
                },
                child: const Text('发起'),
              ),
            ),
          ),
        ),
      );
      await tester.tap(find.text('发起'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('连接'));
      await tester.pumpAndSettle();
      expect(opened, ['https://github.example/authorize']);
      expect(api.probed, isFalse);
      expect(selected, isNull);
      api.authorized = true;
      await tester.pump(const Duration(seconds: 3));
      await tester.pumpAndSettle();
      expect(api.probed, isTrue);
      expect(selected?['authorizationStatus'], 'authorized');
      expect(api.calls.where((call) => call.startsWith('POST')), [
        'POST /api/v1/agent/connections',
        'POST /api/v1/agent/connections/github-a/oauth/start',
        'POST /api/v1/agent/connections/github-a/probe',
      ]);
    },
  );
}
