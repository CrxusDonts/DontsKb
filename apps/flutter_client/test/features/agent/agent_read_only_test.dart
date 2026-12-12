import 'package:flutter_test/flutter_test.dart';
import 'package:dontskb_client/features/agent/agent_conversation_draft.dart';
import 'package:dontskb_client/features/agent/agent_draft_context.dart';
import 'package:dontskb_client/features/agent/agent_goal_operation.dart';
import 'package:dontskb_client/features/agent/agent_outbox_payload.dart';

void main() {
  test('Read-only survives outbox recovery and resets on acceptance', () {
    final body = buildAgentSubmissionBody(
      operationId: 'o',
      trimmed: '只给建议',
      localSentReferences: const [],
      action: 'new_task',
      selectedApprovalMode: 'bypass',
      modelState: (
        modelLoaded: false,
        modelBusy: false,
        hasPendingModel: false,
        conversationModel: null,
      ),
      workflowPayload: null,
      refs: const [],
      targetRef: null,
      documentDraftPayload: null,
      rework: false,
      skills: const [],
      assets: const [],
      timeZone: null,
      readOnly: true,
    );
    expect(body['executionInputs'], {'readOnly': true});
    final draft = AgentConversationDraft(accountScoped: false, owner: null);
    addTearDown(draft.dispose);
    draft.restorePendingBody(body);
    expect(draft.readOnly, isTrue);
    final sent = draft.snapshot(null, null);
    draft.consume(sent);
    expect(draft.readOnly, isFalse);
    draft.restoreRejected(sent);
    expect(draft.readOnly, isTrue);
  });

  test('A narrowing steer carries the target revision and restriction', () {
    const op = AgentGoalOperation(
      kind: AgentGoalKind.steer,
      target: (taskId: 'id', revision: 7),
      operationId: 'op',
      instruction: '停止写入',
      readOnly: true,
    );
    expect(op.toSteerMessageRequest()['executionInputs'], {'readOnly': true});
    expect(op.toSteerMessageRequest()['expectedGoalRevision'], 7);
  });
}
