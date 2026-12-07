import 'dart:async';
import 'dart:io';

import 'package:dio/dio.dart';
// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_controller.dart';
import 'package:dontskb_client/features/agent/agent_location.dart';
import 'package:dontskb_client/features/agent/agent_outbox_payload.dart';
import 'package:dontskb_client/features/agent/agent_screen.dart';
import 'package:dontskb_client/features/agent/agent_submission_store.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

class _MemorySubmissionStore implements AgentSubmissionStore {
  final records = <String, Map<String, dynamic>>{};

  String _key(
    String origin,
    String owner,
    String conversation,
    String operationId,
  ) => '$origin|$owner|$conversation|$operationId';

  @override
  Future<void> write(
    String origin,
    String owner,
    String conversation,
    Map<String, dynamic> body,
  ) async {
    records[_key(origin, owner, conversation, body['operationId'] as String)] =
        Map<String, dynamic>.from(body);
  }

  @override
  Future<List<Map<String, dynamic>>> list(
    String origin,
    String owner,
    String conversation,
  ) async {
    final prefix = '$origin|$owner|$conversation|';
    return records.entries
        .where((entry) => entry.key.startsWith(prefix))
        .map((entry) => Map<String, dynamic>.from(entry.value))
        .toList();
  }

  @override
  Future<void> remove(
    String origin,
    String owner,
    String conversation,
    String operationId,
  ) async {
    records.remove(_key(origin, owner, conversation, operationId));
  }
}

class _SendFailureTestApi extends ApiClient {
  _SendFailureTestApi({this.conversations = const []})
    : super(origin: Uri.parse('http://localhost'));

  final List<Map<String, dynamic>> conversations;
  final events = StreamController<List<int>>.broadcast();
  final submittedMessages = <Map<String, dynamic>>[];
  final modelPuts = <Map<String, dynamic>>[];
  Object? nextCreateError;
  Object? nextMessageError;
  Completer<void>? messageGate;
  String selectedProfileId = 'p1';
  int modelRevision = 1;

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/agent/conversations') {
      return conversations;
    }
    if (path == '/api/v1/agent/settings/approval') {
      return {'defaultMode': 'default'};
    }
    if (path.endsWith('/model-providers')) {
      return {
        'revision': 1,
        'items': [
          {'id': 'prov-1', 'name': 'Provider 1'},
        ],
      };
    }
    if (path == '/api/v1/agent/model-profiles') {
      return {
        'revision': 1,
        'defaultSource': 'personal',
        'defaultProfileId': 'p1',
        'items': [
          {
            'id': 'p1',
            'name': 'Model A',
            'providerId': 'prov-1',
            'enabled': true,
            'archived': false,
            'configurationVersionId': 'v1',
            'revision': 1,
          },
          {
            'id': 'p2',
            'name': 'Model B',
            'providerId': 'prov-1',
            'enabled': true,
            'archived': false,
            'configurationVersionId': 'v2',
            'revision': 2,
          },
        ],
      };
    }
    if (path.endsWith('/model')) {
      return {
        'revision': modelRevision,
        'selection': {'source': 'personal', 'profileId': selectedProfileId},
      };
    }
    if (path.endsWith('/schedules')) {
      return const <Object>[];
    }
    if (path.startsWith('/api/v1/agent/conversations/') &&
        path.endsWith('/snapshot')) {
      final segments = Uri.parse(path).pathSegments;
      final id = segments[segments.length - 2];
      return {
        'conversation': {'id': id, 'title': '测试会话', 'approvalMode': 'default'},
        'messages': const [],
        'tasks': const [],
        'references': const [],
        'sequence': 0,
      };
    }
    return <String, dynamic>{};
  }

  @override
  Future<Object?> put(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path.endsWith('/model')) {
      final body = Map<String, dynamic>.from(data as Map);
      modelPuts.add(body);
      selectedProfileId = '${(body['selection'] as Map)['profileId']}';
      modelRevision++;
      return {
        'revision': modelRevision,
        'selection': {'profileId': selectedProfileId, 'catalogRevision': 1},
      };
    }
    return <String, dynamic>{};
  }

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    final body = Map<String, dynamic>.from(data as Map);
    if (path == '/api/v1/agent/conversations') {
      if (nextCreateError case final error?) {
        nextCreateError = null;
        throw error;
      }
      return {
        'id': 'c-new',
        'title': '新会话',
        'approvalMode': 'default',
        'sequence': 0,
      };
    }
    if (path.endsWith('/messages')) {
      submittedMessages.add(body);
      if (messageGate case final gate?) {
        messageGate = null;
        await gate.future;
      }
      if (nextMessageError case final error?) {
        nextMessageError = null;
        throw error;
      }
      final opId = body['operationId'];
      return {
        'resolution': 'task_created',
        'userMessage': {
          'id': 'u-$opId',
          'conversationId': 'c1',
          'role': 'user',
          'kind': 'user_input',
          'content': body['content'],
          'operationId': opId,
          'linkedTaskId': 't-$opId',
        },
        'task': {
          'id': 't-$opId',
          'conversationId': 'c1',
          'goal': body['content'],
          'goalRevision': 1,
          'status': 'completed',
          'answer': '已收到',
        },
      };
    }
    return <String, dynamic>{};
  }

  @override
  Stream<List<int>> stream(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) => events.stream;
}

Finder _composerField() => find.byWidgetPredicate(
  (w) =>
      w is TextField &&
      (w.decoration?.hintText?.startsWith('向 Agent 提问') ?? false),
);

Future<void> _pumpAgentScreen(
  WidgetTester tester, {
  required _SendFailureTestApi api,
  AgentSubmissionStore? store,
  AgentLocation? location,
  Future<void> Function(String? conversationId)? onOpenSettings,
  Size surfaceSize = const Size(1200, 860),
}) async {
  await tester.binding.setSurfaceSize(surfaceSize);
  addTearDown(() => tester.binding.setSurfaceSize(null));
  await tester.pumpWidget(
    buildWorkspaceShadApp(
      themeMode: ThemeMode.light,
      appBuilder: (_) => MaterialApp(
        theme: workspaceTheme(Brightness.light),
        home: Scaffold(
          body: AgentScreen(
            api: api,
            location: location,
            authenticatedScope: store == null ? null : () => 'alice',
            submissionStore: store,
            onOpenSettings: onOpenSettings,
          ),
        ),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

Future<void> _teardownAgentScreen(
  WidgetTester tester,
  _SendFailureTestApi api,
) async {
  await tester.pumpWidget(const SizedBox.shrink());
  await api.events.close();
  await tester.pump(const Duration(seconds: 31));
}

void main() {
  group('Unified error classification', () {
    test('classifies every HTTP/code/network/timeout case without raw leaks', () {
      final cases =
          <
            ({
              String name,
              Object error,
              bool approvalModeMismatch,
              bool rejected,
              String reason,
              String? actionHint,
              bool shouldReloadModels,
            })
          >[
            (
              name: '401',
              error: const ApiException(message: 'unauth', statusCode: 401),
              approvalModeMismatch: false,
              rejected: true,
              reason: '登录已过期，请重新登录后再试',
              actionHint: 'relogin',
              shouldReloadModels: false,
            ),
            (
              name: '403',
              error: const ApiException(message: 'forbidden', statusCode: 403),
              approvalModeMismatch: false,
              rejected: true,
              reason: '没有权限执行此操作',
              actionHint: null,
              shouldReloadModels: false,
            ),
            (
              name: '404',
              error: const ApiException(message: 'missing', statusCode: 404),
              approvalModeMismatch: false,
              rejected: true,
              reason: '会话或引用对象不存在，请刷新后重试',
              actionHint: null,
              shouldReloadModels: false,
            ),
            (
              name: '413',
              error: const ApiException(message: 'too large', statusCode: 413),
              approvalModeMismatch: false,
              rejected: true,
              reason: '内容或附件超出大小限制，请精简后再发',
              actionHint: null,
              shouldReloadModels: false,
            ),
            (
              name: '409 approvalModeMismatch',
              error: const ApiException(
                message: 'conflict',
                statusCode: 409,
                code: 'operation_conflict',
              ),
              approvalModeMismatch: true,
              rejected: true,
              reason: '会话审批模式已变化，请确认后再发',
              actionHint: null,
              shouldReloadModels: false,
            ),
            (
              name: '409 document_revision_conflict',
              error: const ApiException(
                message: 'stale doc',
                statusCode: 409,
                code: 'document_revision_conflict',
              ),
              approvalModeMismatch: false,
              rejected: true,
              reason: '目标文章已更新，请重新选择后再发',
              actionHint: null,
              shouldReloadModels: false,
            ),
            (
              name: '409 revision_conflict',
              error: const ApiException(
                message: 'stale model',
                statusCode: 409,
                code: 'revision_conflict',
              ),
              approvalModeMismatch: false,
              rejected: true,
              reason: '模型或会话配置已变化，请确认后再发',
              actionHint: null,
              shouldReloadModels: true,
            ),
            (
              name: '409 operation_conflict',
              error: const ApiException(
                message: 'op conflict',
                statusCode: 409,
                code: 'operation_conflict',
              ),
              approvalModeMismatch: false,
              rejected: true,
              reason: '操作状态已变化，请核对后再发',
              actionHint: null,
              shouldReloadModels: false,
            ),
            (
              name: '409 agent_vision_required',
              error: const ApiException(
                message: 'no vision',
                statusCode: 409,
                code: 'agent_vision_required',
              ),
              approvalModeMismatch: false,
              rejected: true,
              reason: '当前消息包含图片，请切换到支持视觉的模型',
              actionHint: 'model_settings',
              shouldReloadModels: false,
            ),
            (
              name: '409 agent_document_draft_scope',
              error: const ApiException(
                message: 'scope',
                statusCode: 409,
                code: 'agent_document_draft_scope',
              ),
              approvalModeMismatch: false,
              rejected: true,
              reason: '请按选定的文章草稿范围重新发送',
              actionHint: null,
              shouldReloadModels: false,
            ),
            (
              name: '409 agent_budget_exhausted',
              error: const ApiException(
                message: 'budget',
                statusCode: 409,
                code: 'agent_budget_exhausted',
              ),
              approvalModeMismatch: false,
              rejected: true,
              reason: '本次执行预算已用尽',
              actionHint: null,
              shouldReloadModels: false,
            ),
            (
              name: '400 clean message',
              error: const ApiException(message: '消息内容不能为空', statusCode: 400),
              approvalModeMismatch: false,
              rejected: true,
              reason: '消息内容不能为空',
              actionHint: null,
              shouldReloadModels: false,
            ),
            (
              name: '400 noisy exception message',
              error: const ApiException(
                message: 'ApiException: bad request\nstacktrace',
                statusCode: 400,
              ),
              approvalModeMismatch: false,
              rejected: true,
              reason: '请求内容不合法，请检查后重发',
              actionHint: null,
              shouldReloadModels: false,
            ),
            (
              name: '503 agent_model_unavailable',
              error: const ApiException(
                message: 'provider down',
                statusCode: 503,
                code: 'agent_model_unavailable',
              ),
              approvalModeMismatch: false,
              rejected: true,
              reason: '模型服务暂不可用，请先检查模型配置',
              actionHint: 'model_settings',
              shouldReloadModels: true,
            ),
            (
              name: '503 agent_sandbox_unavailable',
              error: const ApiException(
                message: 'sandbox down',
                statusCode: 503,
                code: 'agent_sandbox_unavailable',
              ),
              approvalModeMismatch: false,
              rejected: true,
              reason: '代码沙箱暂不可用，请检查 E2B 配置',
              actionHint: null,
              shouldReloadModels: false,
            ),
            (
              name: '503 dependency_unavailable',
              error: const ApiException(
                message: 'db down',
                statusCode: 503,
                code: 'dependency_unavailable',
              ),
              approvalModeMismatch: false,
              rejected: false,
              reason: '服务暂时不可用，请稍后重试',
              actionHint: null,
              shouldReloadModels: false,
            ),
            (
              name: '429 rate limited',
              error: const ApiException(message: 'slow down', statusCode: 429),
              approvalModeMismatch: false,
              rejected: false,
              reason: '请求过于频繁，请稍后重试',
              actionHint: null,
              shouldReloadModels: false,
            ),
            (
              name: '500 server error',
              error: const ApiException(message: 'boom', statusCode: 500),
              approvalModeMismatch: false,
              rejected: false,
              reason: '服务暂时异常，未能确认是否送达',
              actionHint: null,
              shouldReloadModels: false,
            ),
            (
              name: '502 bad gateway',
              error: const ApiException(message: 'bad gw', statusCode: 502),
              approvalModeMismatch: false,
              rejected: false,
              reason: '服务暂时异常，未能确认是否送达',
              actionHint: null,
              shouldReloadModels: false,
            ),
            (
              name: '504 gateway timeout',
              error: const ApiException(
                message: 'upstream timeout',
                statusCode: 504,
                code: upstreamTimeoutCode,
              ),
              approvalModeMismatch: false,
              rejected: false,
              reason: '服务暂时异常，未能确认是否送达',
              actionHint: null,
              shouldReloadModels: false,
            ),
            (
              name: '408 timeout',
              error: const ApiException(message: 'timeout', statusCode: 408),
              approvalModeMismatch: false,
              rejected: false,
              reason: '请求超时，未能确认是否送达',
              actionHint: null,
              shouldReloadModels: false,
            ),
            (
              name: 'TimeoutException',
              error: TimeoutException('timed out after 20s'),
              approvalModeMismatch: false,
              rejected: false,
              reason: '请求超时，未能确认是否送达',
              actionHint: null,
              shouldReloadModels: false,
            ),
            (
              name: 'DioException receiveTimeout',
              error: DioException(
                requestOptions: RequestOptions(path: '/messages'),
                type: DioExceptionType.receiveTimeout,
              ),
              approvalModeMismatch: false,
              rejected: false,
              reason: '请求超时，未能确认是否送达',
              actionHint: null,
              shouldReloadModels: false,
            ),
            (
              name: 'SocketException',
              error: const SocketException('Connection reset by peer'),
              approvalModeMismatch: false,
              rejected: false,
              reason: '网络连接中断，未能确认是否送达',
              actionHint: null,
              shouldReloadModels: false,
            ),
            (
              name: 'DioException connectionError',
              error: DioException(
                requestOptions: RequestOptions(path: '/messages'),
                type: DioExceptionType.connectionError,
              ),
              approvalModeMismatch: false,
              rejected: false,
              reason: '网络连接中断，未能确认是否送达',
              actionHint: null,
              shouldReloadModels: false,
            ),
            (
              name: 'FormatException fallback',
              error: const FormatException('Unexpected character at 0'),
              approvalModeMismatch: false,
              rejected: false,
              reason: '未能确认是否送达，可重试核实',
              actionHint: null,
              shouldReloadModels: false,
            ),
          ];

      for (final c in cases) {
        final actual = classifyAgentSubmissionFailure(
          c.error,
          approvalModeMismatch: c.approvalModeMismatch,
        );
        expect(
          isAgentSubmissionRejected(
            c.error,
            approvalModeMismatch: c.approvalModeMismatch,
          ),
          c.rejected,
          reason: '${c.name} isAgentSubmissionRejected mismatch',
        );
        expect(actual.rejected, c.rejected, reason: '${c.name} rejected');
        expect(actual.reason, c.reason, reason: '${c.name} reason');
        expect(actual.actionHint, c.actionHint, reason: '${c.name} actionHint');
        expect(
          actual.shouldReloadModels,
          c.shouldReloadModels,
          reason: '${c.name} shouldReloadModels',
        );
        expect(actual.reason, isNot(contains('ApiException')));
        expect(actual.reason, isNot(contains('DioException')));
        expect(actual.reason, isNot(contains('SocketException')));
        expect(actual.reason, isNot(contains('FormatException')));
      }
    });
  });

  group('Inline send-failure bubble UX', () {
    testWidgets(
      'unconfirmed failure renders inline bar without spinner or top banner, and retry reuses exact operationId',
      (tester) async {
        final api = _SendFailureTestApi(
          conversations: [
            {'id': 'c1', 'title': '测试会话'},
          ],
        );
        final store = _MemorySubmissionStore();
        api.nextMessageError = const ApiException(
          message: 'server boom',
          statusCode: 500,
        );

        await _pumpAgentScreen(
          tester,
          api: api,
          store: store,
          location: agentLocation(AgentView.conversation, conversation: 'c1'),
        );

        await tester.enterText(_composerField(), '需要核实的消息');
        await tester.tap(find.byTooltip('发送'));
        await tester.pumpAndSettle();

        expect(find.text('发送未确认 · 服务暂时异常，未能确认是否送达'), findsOneWidget);
        expect(find.text('重试'), findsOneWidget);
        expect(find.text('编辑'), findsOneWidget);
        expect(find.text('删除'), findsOneWidget);
        expect(find.byType(KbSpinner), findsNothing);
        expect(find.byType(KbBanner), findsNothing);
        expect(find.byTooltip('核实并重试'), findsNothing);

        // Send button must be disabled when composer is empty while unconfirmed exists.
        final sendIconButton = tester.widget<IconButton>(
          find.byWidgetPredicate(
            (w) => w is IconButton && w.tooltip == '发送',
          ),
        );
        expect(sendIconButton.onPressed, isNull);

        // Typing new text and clicking Send does NOT silently resend the old unconfirmed message.
        await tester.enterText(_composerField(), '一条新消息');
        await tester.pump();
        await tester.tap(find.byTooltip('发送'));
        await tester.pumpAndSettle();
        expect(api.submittedMessages, hasLength(1));
        expect(find.text('请先在上方未确认消息上点击重试、编辑或删除'), findsOneWidget);
        expect(
          tester.widget<TextField>(_composerField()).controller!.text,
          '一条新消息',
        );

        // Clicking inline 重试 flips back to sending with spinner and reuses exact operationId.
        final retryGate = Completer<void>();
        api.messageGate = retryGate;
        await tester.tap(find.text('重试'));
        await tester.pump();

        expect(find.text('发送未确认 · 服务暂时异常，未能确认是否送达'), findsNothing);
        expect(
          find.byWidgetPredicate(
            (w) => w is KbSpinner && w.label == 'Agent 正在响应',
          ),
          findsOneWidget,
        );
        expect(api.submittedMessages, hasLength(2));
        expect(
          api.submittedMessages[1]['operationId'],
          api.submittedMessages[0]['operationId'],
        );
        expect(api.submittedMessages[1]['content'], '需要核实的消息');

        retryGate.complete();
        await tester.pumpAndSettle();
        expect(find.text('已收到'), findsOneWidget);
        expect(store.records, isEmpty);

        await _teardownAgentScreen(tester, api);
      },
    );

    testWidgets(
      'discarding an unconfirmed bubble clears storage and unlocks model switching and new sends',
      (tester) async {
        final api = _SendFailureTestApi(
          conversations: [
            {'id': 'c1', 'title': '测试会话'},
          ],
        );
        final store = _MemorySubmissionStore();
        api.nextMessageError = const ApiException(
          message: 'offline',
          statusCode: 503,
          code: 'dependency_unavailable',
        );

        await _pumpAgentScreen(
          tester,
          api: api,
          store: store,
          location: agentLocation(AgentView.conversation, conversation: 'c1'),
        );

        await tester.enterText(_composerField(), '卡住的消息');
        await tester.tap(find.byTooltip('发送'));
        await tester.pumpAndSettle();

        expect(find.text('发送未确认 · 服务暂时不可用，请稍后重试'), findsOneWidget);
        expect(store.records, hasLength(1));

        // Model picker is locked while unconfirmed exists.
        await tester.tap(find.byKey(const ValueKey('agent-model-picker')));
        await tester.pumpAndSettle();
        expect(
          find.byKey(const ValueKey('agent-model-popover-surface')),
          findsNothing,
        );

        // Discard unlocks immediately and shows gentle non-blocking notice.
        await tester.tap(find.text('删除'));
        await tester.pumpAndSettle();
        expect(find.text('卡住的消息'), findsNothing);
        expect(store.records, isEmpty);
        expect(find.text('已移除本地未确认消息；若服务端已受理，刷新后会同步显示'), findsOneWidget);

        // Model picker is unlocked now!
        await tester.tap(find.byKey(const ValueKey('agent-model-picker')));
        await tester.pumpAndSettle();
        expect(
          find.byKey(const ValueKey('agent-model-popover-surface')),
          findsOneWidget,
        );
        await tester.tap(find.text('Model B'));
        await tester.pumpAndSettle();
        expect(api.modelPuts, hasLength(1));

        // New send works cleanly!
        await tester.enterText(_composerField(), '解锁后的新消息');
        await tester.tap(find.byTooltip('发送'));
        await tester.pumpAndSettle();
        expect(api.submittedMessages.last['content'], '解锁后的新消息');
        expect(find.text('已收到'), findsOneWidget);

        await _teardownAgentScreen(tester, api);
      },
    );

    testWidgets(
      'rejected 503 agent_model_unavailable shows 配置模型 + 编辑重发 + 删除 and confirms before overwriting non-empty draft',
      (tester) async {
        final api = _SendFailureTestApi(
          conversations: [
            {'id': 'c1', 'title': '测试会话'},
          ],
        );
        final store = _MemorySubmissionStore();
        api.nextMessageError = const ApiException(
          message: 'model down',
          statusCode: 503,
          code: 'agent_model_unavailable',
        );
        var settingsOpened = 0;

        await _pumpAgentScreen(
          tester,
          api: api,
          store: store,
          location: agentLocation(AgentView.conversation, conversation: 'c1'),
          onOpenSettings: (_) async => settingsOpened++,
        );

        await tester.enterText(_composerField(), '原失败消息');
        await tester.tap(find.byTooltip('发送'));
        await tester.pumpAndSettle();

        expect(find.text('发送失败 · 模型服务暂不可用，请先检查模型配置'), findsOneWidget);
        expect(find.text('配置模型'), findsOneWidget);
        expect(find.text('编辑重发'), findsOneWidget);
        expect(find.text('删除'), findsOneWidget);
        expect(find.text('重试'), findsNothing);
        expect(find.byType(KbSpinner), findsNothing);
        expect(find.byType(KbBanner), findsNothing);
        expect(store.records, isEmpty);

        // Tapping 配置模型 triggers settings callback.
        await tester.tap(find.text('配置模型'));
        await tester.pumpAndSettle();
        expect(settingsOpened, 1);

        // Typing a draft then tapping 编辑重发 asks confirmation before overwriting.
        await tester.enterText(_composerField(), '已有草稿');
        await tester.pump();
        await tester.tap(find.text('编辑重发'));
        await tester.pumpAndSettle();
        expect(find.text('当前输入框已有未发送草稿，是否用这条消息覆盖？'), findsOneWidget);

        // Cancel preserves both draft and failed bubble.
        await tester.tap(find.text('取消'));
        await tester.pumpAndSettle();
        expect(
          tester.widget<TextField>(_composerField()).controller!.text,
          '已有草稿',
        );
        expect(find.text('原失败消息'), findsOneWidget);

        // Confirming overwrites composer and removes failed bubble.
        await tester.tap(find.text('编辑重发'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('覆盖'));
        await tester.pumpAndSettle();
        expect(
          tester.widget<TextField>(_composerField()).controller!.text,
          '原失败消息',
        );
        expect(find.text('发送失败 · 模型服务暂不可用，请先检查模型配置'), findsNothing);

        await _teardownAgentScreen(tester, api);
      },
    );

    testWidgets(
      'first-message failure renders cleanly on narrow Android width without overflow',
      (tester) async {
        final api = _SendFailureTestApi();
        final store = _MemorySubmissionStore();
        api.nextCreateError = const ApiException(
          message: 'model down',
          statusCode: 503,
          code: 'agent_model_unavailable',
        );

        await _pumpAgentScreen(
          tester,
          api: api,
          store: store,
          surfaceSize: const Size(360, 780),
        );

        await tester.enterText(_composerField(), '首条窄屏消息');
        await tester.tap(find.byTooltip('发送'));
        await tester.pumpAndSettle();

        expect(find.text('首条窄屏消息'), findsOneWidget);
        expect(find.text('发送失败 · 模型服务暂不可用，请先检查模型配置'), findsOneWidget);
        expect(find.text('配置模型'), findsOneWidget);
        expect(find.text('编辑重发'), findsOneWidget);
        expect(find.text('删除'), findsOneWidget);
        expect(find.byType(KbSpinner), findsNothing);
        expect(find.byType(KbBanner), findsNothing);
        expect(tester.takeException(), isNull);

        await _teardownAgentScreen(tester, api);
      },
    );

    test(
      'restored outbox submission defaults to unconfirmed reason without top-level feedback notice',
      () async {
        final api = _SendFailureTestApi(
          conversations: [
            {'id': 'c1', 'title': '测试会话'},
          ],
        );
        final store = _MemorySubmissionStore();
        await store.write(api.origin, 'alice', 'c1', {
          'operationId': 'op-restored',
          'content': '重开前发出的消息',
          'action': 'auto',
          '_localCreatedAt': '2026-12-07T00:00:00Z',
        });

        final vm = AgentController(
          api,
          goalOwner: () => 'alice',
          submissionStore: store,
        );
        addTearDown(vm.dispose);

        await vm.select('c1');
        expect(vm.error, isNull);
        expect(vm.feedback.notices, isEmpty);
        final msg = vm.snapshot!.messages.single;
        expect(msg['_localStatus'], 'unconfirmed');
        expect(msg['_localErrorReason'], agentRestoredUnconfirmedReason);

        final taken = await vm.takeLocalSubmissionForEdit('op-restored');
        expect(taken?.status, 'unconfirmed');
        expect(taken?.body['content'], '重开前发出的消息');
        expect(vm.hasPendingTaskSubmission, isFalse);
        expect(vm.snapshot!.messages, isEmpty);
        expect(store.records, isEmpty);
      },
    );
  });
}
