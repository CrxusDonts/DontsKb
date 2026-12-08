import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_execution_tool_meta.dart';
import 'package:dontskb_client/features/agent/agent_location.dart';
import 'package:dontskb_client/features/agent/agent_overview_summary.dart';
import 'package:dontskb_client/features/agent/agent_proposal_review_helpers.dart';
import 'package:dontskb_client/features/agent/agent_protocol.dart';
import 'package:dontskb_client/features/agent/agent_screen.dart';
import 'package:dontskb_client/features/agent/agent_system_action_card.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

const _convId = '11111111-1111-4111-8111-111111111111';
const _taskId = '22222222-2222-4222-8222-222222222221';
const _msgId = '33333333-3333-4333-8333-333333333331';
const _proposalId = '44444444-4444-4444-8444-444444444441';

class _SystemActionApi extends ApiClient {
  _SystemActionApi({
    required this.snapshotJson,
    required this.proposalDetails,
  }) : super(origin: Uri.parse('http://localhost'));

  Map<String, dynamic> snapshotJson;
  final Map<String, Map<String, dynamic>> proposalDetails;
  final events = StreamController<List<int>>.broadcast();
  final decisions = <({String path, Map<String, dynamic> data})>[];

  void emitSse(Map<String, dynamic> event) {
    events.add(utf8.encode('data: ${jsonEncode(event)}\n\n'));
  }

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/agent/conversations') {
      return [snapshotJson['conversation']];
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
        ],
      };
    }
    if (path.endsWith('/model')) {
      return {
        'revision': 1,
        'selection': {'source': 'personal', 'profileId': 'p1'},
      };
    }
    if (path.endsWith('/schedules')) {
      return const <Object>[];
    }
    if (path.endsWith('/snapshot')) {
      return snapshotJson;
    }
    if (path.startsWith('/api/v1/agent/proposals/')) {
      final id = path.split('/').last;
      return proposalDetails[id] ?? <String, dynamic>{};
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
    final body = agentMap(data);
    decisions.add((path: path, data: body));
    final segments = Uri.parse(path).pathSegments;
    if (segments.length >= 6 && segments[3] == 'proposals') {
      final id = segments[4];
      final action = segments[5];
      final existing = proposalDetails[id]!;
      final proposal = Map<String, dynamic>.from(agentMap(existing['proposal']));
      if (action == 'confirm') {
        proposal['status'] = 'applied';
        proposal['receipt'] = {
          'action': 'system_action',
          'operationId': body['operationId'],
        };
      } else if (action == 'reject') {
        proposal['status'] = 'rejected';
      }
      proposalDetails[id] = {...existing, 'proposal': proposal};
      return proposal;
    }
    return <String, dynamic>{};
  }

  @override
  Stream<List<int>> stream(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) => events.stream;

  void close() => events.close();
}

Widget _wrapApp(Widget child) => MaterialApp(
  theme: workspaceTheme(Brightness.light),
  home: Scaffold(body: child),
);

Future<void> _settle(WidgetTester tester) async {
  await tester.pump();
  await tester.pump(const Duration(milliseconds: 300));
  await tester.pump(const Duration(milliseconds: 300));
}

Map<String, dynamic> _baseProposal({
  String id = _proposalId,
  String status = 'pending',
  bool autoApproved = false,
  Map<String, dynamic>? receipt,
  String summary = '移动文档到架构目录',
}) => <String, dynamic>{
  'id': id,
  'taskId': _taskId,
  'goalRevision': 1,
  'kind': 'system_action',
  'status': status,
  'digest': 'digest-$id',
  'summary': summary,
  'autoApproved': autoApproved,
  'receipt': ?receipt,
};

Map<String, dynamic> _snapshotWithProposal(
  Map<String, dynamic> proposal, {
  String approvalMode = 'default',
}) => {
  'conversation': {
    'id': _convId,
    'title': '系统操作会话',
    'approvalMode': approvalMode,
  },
  'tasks': [
    {
      'id': _taskId,
      'conversationId': _convId,
      'goal': '帮我整理文档',
      'goalRevision': 1,
      'status': proposal['status'] == 'pending'
          ? 'waiting_confirmation'
          : 'completed',
      'triggerMessageId': _msgId,
      'proposals': [proposal],
      'createdAt': '2026-12-09T02:00:00Z',
    },
  ],
  'messages': [
    {
      'id': _msgId,
      'conversationId': _convId,
      'role': 'user',
      'kind': 'user_input',
      'content': '帮我整理文档',
      'linkedTaskId': _taskId,
      'createdAt': '2026-12-09T02:00:00Z',
    },
  ],
  'references': const [],
  'memoryUpdates': const [],
  'sequence': 1,
};

void main() {
  setUpAll(() {
    HttpOverrides.global = null;
  });

  group('execution semantics & system action model helpers', () {
    test('maps capture, manage_doc, manage_blog, workspace and legacy create_capture labels & icons', () {
      expect(agentExecutionToolLabel('capture'), '收集箱操作');
      expect(agentExecutionToolLabel('manage_doc'), '管理文档');
      expect(agentExecutionToolLabel('manage_blog'), '管理博客');
      expect(agentExecutionToolLabel('workspace'), '工作区操作');
      expect(agentExecutionToolLabel('create_capture'), '整理收集条目');
      expect(agentExecutionToolLabel('preparing:manage_blog'), '管理博客');

      expect(agentExecutionCategory({'name': 'capture'}), 'capture');
      expect(agentExecutionCategory({'name': 'manage_doc'}), 'document');
      expect(agentExecutionCategory({'name': 'manage_blog'}), 'blog');
      expect(agentExecutionCategory({'name': 'workspace'}), 'workspace');
      expect(
        agentExecutionCategory({'name': 'manage_doc', 'category': 'read'}),
        'read',
      );

      expect(
        agentExecutionToolIcon({'name': 'capture'}),
        LucideIcons.inbox,
      );
      expect(
        agentExecutionToolIcon({'name': 'manage_doc'}),
        LucideIcons.folderTree,
      );
      expect(
        agentExecutionToolIcon({'name': 'manage_blog'}),
        LucideIcons.globe,
      );
      expect(
        agentExecutionToolIcon({'name': 'workspace'}),
        LucideIcons.slidersHorizontal,
      );
    });

    test('parses AgentSystemActionDetail, overview counts, and receipt label', () {
      final parsed = AgentSystemActionDetail.tryFromJson({
        'domain': 'blog',
        'action': 'publish',
        'title': '公开发布博客文章',
        'summary': '将《架构演进》发布到公开博客',
        'riskLevel': 'high',
        'requiresExplicitApproval': true,
        'targetRef': {'refType': 'document', 'documentId': 'doc-42'},
        'targetLabel': '架构演进',
        'changes': [
          {'label': '发布状态', 'before': '草稿', 'after': '已公开'},
          {'label': 'Slug', 'after': 'arch-evolution'},
        ],
      });
      expect(parsed, isNotNull);
      expect(parsed!.domain, 'blog');
      expect(parsed.requiresExplicitApproval, isTrue);
      expect(parsed.changes.length, 2);
      expect(parsed.changes.first.before, '草稿');
      expect(parsed.changes.first.after, '已公开');

      expect(agentSystemActionDomainLabel('capture'), '收集箱');
      expect(agentSystemActionDomainLabel('document'), '文档');
      expect(agentSystemActionDomainLabel('blog'), '博客');
      expect(agentSystemActionDomainLabel('workspace'), '工作区');
      expect(agentSystemActionRiskMeta('high').label, '高风险');
      expect(agentSystemActionRiskMeta('medium').label, '中风险');
      expect(agentSystemActionRiskMeta('low').label, '低风险');

      final overview = AgentOverviewSummary.fromTasks([
        {
          'id': _taskId,
          'status': 'waiting_confirmation',
          'proposals': [_baseProposal()],
        },
      ]);
      expect(overview.pendingOtherCount, 1);
      expect(overview.pendingOtherTarget?.proposalId, _proposalId);

      expect(
        formatProposalReceiptLabel(
          {'action': 'system_action'},
          create: false,
          mcp: false,
        ),
        '已执行系统操作',
      );
    });
  });

  group('AgentSystemActionCard widget & AgentScreen integration', () {
    testWidgets('renders structured system_action card, opens target link, confirms and triggers business refresh', (tester) async {
      await tester.binding.setSurfaceSize(const Size(1280, 860));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final proposal = _baseProposal();
      final api = _SystemActionApi(
        snapshotJson: _snapshotWithProposal(proposal),
        proposalDetails: {
          _proposalId: {
            'proposal': proposal,
            'systemAction': {
              'domain': 'document',
              'action': 'move',
              'title': '移动文档到新目录',
              'summary': '将《设计规格》移动到「工程架构」下',
              'riskLevel': 'medium',
              'requiresExplicitApproval': false,
              'targetRef': {
                'refType': 'document',
                'documentId': 'doc-99',
                'revision': 4,
              },
              'targetLabel': '设计规格',
              'changes': [
                {'label': '父级目录', 'before': '收件箱', 'after': '工程架构'},
                {'label': '排序位置', 'after': '第 1 项'},
              ],
            },
          },
        },
      );
      addTearDown(api.close);

      String? openedDoc;
      var refreshCount = 0;

      await tester.pumpWidget(
        _wrapApp(
          AgentScreen(
            api: api,
            location: agentLocation(
              AgentView.conversation,
              conversation: _convId,
            ),
            onOpenDocument: (id) => openedDoc = id,
            onBusinessApplied: () => refreshCount++,
          ),
        ),
      );
      await _settle(tester);

      expect(
        find.byKey(const ValueKey('agent-system-action-card-$_proposalId')),
        findsOneWidget,
      );
      expect(find.text('移动文档到新目录'), findsOneWidget);
      expect(find.text('中风险'), findsOneWidget);
      expect(find.text('将《设计规格》移动到「工程架构」下'), findsOneWidget);
      expect(find.text('收件箱'), findsOneWidget);
      expect(find.text('工程架构'), findsOneWidget);
      expect(find.text('第 1 项'), findsOneWidget);
      expect(
        find.byKey(const ValueKey('agent-system-action-explicit-approval')),
        findsNothing,
      );

      // Tapping target link navigates to the referenced document.
      await tester.tap(
        find.byKey(const ValueKey('agent-system-action-target')),
      );
      await tester.pump();
      expect(openedDoc, 'doc-99');

      // Confirm sends POST /proposals/{id}/confirm and triggers refresh.
      await tester.tap(
        find.byKey(const ValueKey('agent-system-action-confirm')),
      );
      await _settle(tester);

      expect(api.decisions.length, 1);
      expect(
        api.decisions.single.path,
        '/api/v1/agent/proposals/$_proposalId/confirm',
      );
      expect(api.decisions.single.data['digest'], 'digest-$_proposalId');
      expect(refreshCount, 1);
      expect(find.text('已确认执行，原任务继续执行。'), findsOneWidget);
    });

    testWidgets('highlights high-risk explicit approval for manage_blog publish even in bypass mode and supports rejection', (tester) async {
      await tester.binding.setSurfaceSize(const Size(1280, 860));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final proposal = _baseProposal(summary: '公开发布博客文章');
      final api = _SystemActionApi(
        snapshotJson: _snapshotWithProposal(proposal, approvalMode: 'bypass'),
        proposalDetails: {
          _proposalId: {
            'proposal': proposal,
            'systemAction': {
              'domain': 'blog',
              'action': 'publish',
              'title': '公开发布博客文章',
              'summary': '将文章发布到公网博客，所有访客可见',
              'riskLevel': 'high',
              'requiresExplicitApproval': true,
              'targetRef': {
                'refType': 'document',
                'documentId': 'doc-blog-1',
              },
              'targetLabel': '2026 年度复盘',
              'changes': [
                {'label': '可见性', 'before': '仅自己可见', 'after': '公开博客'},
              ],
            },
          },
        },
      );
      addTearDown(api.close);

      var refreshCount = 0;

      await tester.pumpWidget(
        _wrapApp(
          AgentScreen(
            api: api,
            location: agentLocation(
              AgentView.conversation,
              conversation: _convId,
            ),
            onBusinessApplied: () => refreshCount++,
          ),
        ),
      );
      await _settle(tester);

      expect(find.text('高风险'), findsOneWidget);
      expect(
        find.byKey(const ValueKey('agent-system-action-explicit-approval')),
        findsOneWidget,
      );
      expect(find.text('确认公开执行'), findsOneWidget);

      await tester.tap(
        find.byKey(const ValueKey('agent-system-action-reject')),
      );
      await _settle(tester);

      expect(api.decisions.length, 1);
      expect(
        api.decisions.single.path,
        '/api/v1/agent/proposals/$_proposalId/reject',
      );
      expect(refreshCount, 0);
      expect(find.text('已拒绝，原任务继续执行。'), findsOneWidget);
    });

    testWidgets('renders Bypass badge for auto-approved system_action and triggers business refresh on live SSE auto-apply', (tester) async {
      await tester.binding.setSurfaceSize(const Size(1280, 860));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final initialProposal = _baseProposal(
        status: 'pending',
        summary: '更新工作区主题偏好',
      );
      final appliedProposal = _baseProposal(
        status: 'applied',
        autoApproved: true,
        receipt: {
          'action': 'system_action',
          'operationId': 'op-auto-1',
        },
        summary: '更新工作区主题偏好',
      );
      final api = _SystemActionApi(
        snapshotJson: _snapshotWithProposal(
          initialProposal,
          approvalMode: 'bypass',
        ),
        proposalDetails: {
          _proposalId: {
            'proposal': appliedProposal,
            'systemAction': {
              'domain': 'workspace',
              'action': 'preferences_update',
              'title': '更新界面偏好',
              'summary': '切换阅读主题为深色模式',
              'riskLevel': 'low',
              'requiresExplicitApproval': false,
              'changes': [
                {'label': '主题', 'before': '浅色', 'after': '深色'},
              ],
            },
          },
        },
      );
      addTearDown(api.close);

      var refreshCount = 0;

      await tester.pumpWidget(
        _wrapApp(
          AgentScreen(
            api: api,
            location: agentLocation(
              AgentView.conversation,
              conversation: _convId,
            ),
            onBusinessApplied: () => refreshCount++,
          ),
        ),
      );
      await _settle(tester);
      expect(refreshCount, 0);

      // Simulate SSE task event delivering an auto-approved SYSTEM_ACTION proposal.
      api.emitSse({
        'schemaVersion': 2,
        'eventId': 'ev-auto-2',
        'conversationId': _convId,
        'taskId': _taskId,
        'sequence': 2,
        'kind': 'task',
        'payload': {
          'task': {
            'id': _taskId,
            'conversationId': _convId,
            'goal': '帮我整理文档',
            'goalRevision': 1,
            'status': 'completed',
            'triggerMessageId': _msgId,
            'proposals': [appliedProposal],
            'answer': '已为你切换深色主题。',
            'createdAt': '2026-12-09T02:00:00Z',
          },
        },
      });
      await _settle(tester);

      expect(refreshCount, 1);
      final bypassPill = find.byKey(
        const ValueKey('agent-system-action-bypass'),
      );
      expect(bypassPill, findsOneWidget);
      expect(
        find.descendant(of: bypassPill, matching: find.text('Bypass')),
        findsOneWidget,
      );
      expect(find.text('已由自动执行模式应用，原任务继续执行。'), findsOneWidget);
    });
  });
}
