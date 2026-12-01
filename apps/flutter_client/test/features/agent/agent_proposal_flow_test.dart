import 'package:dio/dio.dart';
// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_controller.dart';
import 'package:dontskb_client/features/agent/agent_conversation_draft.dart';
import 'package:dontskb_client/features/agent/agent_proposal_flow.dart';
import 'package:dontskb_client/features/agent/agent_protocol.dart';
import 'package:dontskb_client/features/agent/agent_user_input_card.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

const _documentProposal = {
  'id': 'review',
  'kind': 'document_edit',
  'taskId': 'task',
  'goalRevision': 1,
};

class _ProposalApi extends ApiClient {
  _ProposalApi() : super(origin: Uri.parse('http://localhost'));

  final paths = <String>[];
  Map<String, dynamic>? detail;

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    paths.add(path);
    return detail;
  }
}

void main() {
  late _ProposalApi api;
  late AgentController controller;
  late AgentConversationDraft draft;
  late AgentProposalFlow flow;
  late List<({String task, String proposal})> workspaceOpens;
  late List<String> notices;
  late List<String> actions;

  AgentSnapshot snapshot(int goalRevision) => AgentSnapshot(
    {'id': 'conversation'},
    [
      {
        'id': 'task',
        'goalRevision': goalRevision,
        'status': 'waiting_confirmation',
        'proposals': [_documentProposal],
      },
    ],
    0,
  );

  setUp(() {
    api = _ProposalApi();
    controller = AgentController(api)..snapshot = snapshot(1);
    draft = AgentConversationDraft(accountScoped: false, owner: null);
    workspaceOpens = [];
    notices = [];
    actions = [];
    flow = AgentProposalFlow(
      controller: controller,
      draft: draft,
      isScopeCurrent: (id, _) => id == controller.id,
      openInWorkspace: (task, proposal) async {
        workspaceOpens.add((task: task, proposal: proposal));
      },
      reviewActions: () => (
        beforeDocumentWrite: null,
        onOpenDocument: null,
        onBusinessApplied: null,
      ),
      canAdjust: () => true,
      onNotice: notices.add,
      focusComposer: () => actions.add('focus'),
    );
    addTearDown(controller.dispose);
    addTearDown(draft.dispose);
  });

  Future<BuildContext> mountContext(WidgetTester tester) async {
    late BuildContext host;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Builder(
            builder: (context) {
              host = context;
              return const SizedBox.shrink();
            },
          ),
        ),
      ),
    );
    return host;
  }

  testWidgets('document review routes to the owning task workspace', (
    tester,
  ) async {
    final context = await mountContext(tester);
    await flow.open(
      context,
      _documentProposal,
      conversationId: 'conversation',
      account: null,
    );
    expect(workspaceOpens, [(task: 'task', proposal: 'review')]);
    expect(api.paths, isEmpty);
  });

  testWidgets('ASK opens in a dialog using the loaded detail', (tester) async {
    final previous = KbMotion.disableContinuousAnimations;
    KbMotion.disableContinuousAnimations = true;
    addTearDown(() => KbMotion.disableContinuousAnimations = previous);
    const question = {
      'id': 'question',
      'kind': 'user_input',
      'status': 'pending',
    };
    api.detail = {
      'proposal': question,
      'userInput': {
        'title': '选择范围',
        'questions': [
          {
            'id': 'scope',
            'prompt': '整理哪些资料？',
            'selectionMode': 'single',
            'options': [
              {'id': 'recent', 'label': '近期文章'},
            ],
          },
        ],
      },
    };
    final context = await mountContext(tester);
    final opening = flow.open(
      context,
      question,
      conversationId: 'conversation',
      account: null,
    );
    await tester.pumpAndSettle();
    final card = tester.widget<AgentUserInputCard>(
      find.byType(AgentUserInputCard),
    );
    expect(card.initialDetail, api.detail);
    expect(find.text('整理哪些资料？'), findsOneWidget);
    expect(workspaceOpens, isEmpty);
    expect(api.paths, ['/api/v1/agent/proposals/question']);
    await tester.tap(find.text('关闭'));
    await tester.pumpAndSettle();
    await opening;
  });

  testWidgets('adjustment requires the proposal task revision to be current', (
    tester,
  ) async {
    draft.input.text = '保留本轮要求';
    final review = flow.buildReview(
      _documentProposal,
      () => actions.add('close'),
      conversationId: 'conversation',
      account: null,
    );
    controller.snapshot = snapshot(2);
    review.onAdjust!();
    expect(draft.input.text, '保留本轮要求');
    expect(draft.adjustmentTarget, isNull);
    expect(actions, isEmpty);

    controller.snapshot = snapshot(1);
    review.onAdjust!();
    expect(draft.input.text, '保留本轮要求\n\n请调整：');
    expect(draft.adjustmentTarget, (taskId: 'task', revision: 1));
    expect(draft.input.selection.baseOffset, draft.input.text.length);
    expect(actions, ['focus', 'close']);
    tester.binding.scheduleFrame();
    await tester.pump();
    expect(actions, ['focus', 'close', 'focus']);
    expect(notices, isEmpty);
  });
}
