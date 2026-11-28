import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_conversation_draft.dart';
import 'package:dontskb_client/features/agent/agent_workspace_article_flow.dart';
import 'package:dontskb_client/features/agent/agent_workspace_data.dart';

const _output = {
  'id': 'output',
  'version': 3,
  'sha256': '5bf9bea31a36ea7b1b5f88fb51fcb48d3bb585942e173c09ff8bab0e64f05fa2',
  'relativePath': 'outputs/research.md',
  'fileName': 'research.md',
};

AgentWorkspaceData _workspace({
  int goalRevision = 5,
  Map<String, dynamic> output = _output,
}) => AgentWorkspaceData(
  task: {'id': 'task', 'goalRevision': goalRevision},
  outputs: [output],
  sandbox: const {},
  inputs: const [],
  files: const [],
  commands: const [],
  materials: const [],
  proposals: const [],
);

class _DocumentApi extends ApiClient {
  _DocumentApi(this.calls) : super(origin: Uri.parse('http://localhost'));

  final List<String> calls;
  final detail = Completer<Map<String, Object?>>();

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) {
    calls.add(path);
    return detail.future;
  }
}

void main() {
  final source = workspaceArticleSource(_workspace().task, _output)!;
  const conversation = 'conversation';
  const owner = 'owner';

  test('the article request uses the selected output and task revisions', () {
    const action = AgentWorkspaceArticleAction.create;
    expect(workspaceArticleRequest(action, source, 5, _workspace()), (
      action: action,
      source: source,
    ));
    expect(
      workspaceArticleRequest(action, source, 5, _workspace(goalRevision: 6)),
      isNull,
    );
    expect(
      workspaceArticleRequest(
        action,
        source,
        5,
        _workspace(output: {..._output, 'version': 4}),
      ),
      isNull,
    );
  });

  late AgentConversationDraft draft;
  late AgentWorkspaceArticleFlow flow;
  late _DocumentApi api;
  late List<String> calls;
  late List<String> notices;
  late bool isCurrent;
  late Map<String, dynamic>? chosen;

  setUp(() {
    calls = [];
    notices = [];
    isCurrent = true;
    chosen = {'id': 'doc/1'};
    draft = AgentConversationDraft(accountScoped: true, owner: owner)
      ..adopt(conversation, owner);
    api = _DocumentApi(calls);
    flow = AgentWorkspaceArticleFlow(
      api: api,
      draft: draft,
      composerBlocked: () => false,
      isScopeCurrent: (id, account) =>
          id == conversation && account == owner && isCurrent,
      chooseDocument: () async {
        calls.add('choose');
        return chosen;
      },
      onNotice: notices.add,
      onStaged: () => calls.add('focus'),
    );
    addTearDown(draft.dispose);
    addTearDown(flow.dispose);
  });

  test(
    'create stages the versioned source locally without touching input',
    () async {
      draft.input.text = '保留要求';
      draft.steerMode = true;
      expect(
        await flow.stage(
          (action: AgentWorkspaceArticleAction.create, source: source),
          conversation: conversation,
          owner: owner,
        ),
        isTrue,
      );
      expect(calls, ['focus']);
      expect(draft.article?.source, source);
      expect(draft.article?.target?.toJson(), {'kind': 'create'});
      expect(draft.input.text, '保留要求');
      expect(draft.steerMode, isFalse);

      flow.removeTarget(conversation, owner);
      expect(draft.article?.source, source);
      expect(draft.article?.target, isNull);
      flow.removeSource();
      expect(draft.article, isNull);
    },
  );

  test(
    'insert saves the open article before reading its target revision',
    () async {
      final staging = flow.stage(
        (action: AgentWorkspaceArticleAction.insert, source: source),
        conversation: conversation,
        owner: owner,
        openDocumentId: 'doc/1',
        saveOpenDocument: () async {
          calls.add('save');
          return true;
        },
      );
      expect(flow.selectingDocument, isTrue);
      await Future<void>.delayed(Duration.zero);
      expect(calls, ['choose', 'save', '/api/v1/documents/doc%2F1']);
      expect(draft.article, isNull);
      api.detail.complete({'id': 'doc/1', 'title': '页面甲', 'revision': 7});

      expect(await staging, isTrue);
      expect(flow.selectingDocument, isFalse);
      expect(draft.article?.documentTitle, '页面甲');
      expect(draft.article?.target?.toJson(), {
        'kind': 'insert',
        'documentId': 'doc/1',
        'baseRevision': 7,
      });
      expect(calls.last, 'focus');
      expect(notices, isEmpty);
    },
  );

  test(
    'cancelling or declining save leaves the existing draft intact',
    () async {
      await flow.stage(
        (action: AgentWorkspaceArticleAction.create, source: source),
        conversation: conversation,
        owner: owner,
      );
      final existing = draft.article;
      calls.clear();
      chosen = null;
      final request = (
        action: AgentWorkspaceArticleAction.insert,
        source: source,
      );
      expect(
        await flow.stage(request, conversation: conversation, owner: owner),
        isFalse,
      );
      chosen = {'id': 'doc/1'};
      expect(
        await flow.stage(
          request,
          conversation: conversation,
          owner: owner,
          openDocumentId: 'doc/1',
          saveOpenDocument: () async {
            calls.add('save');
            return false;
          },
        ),
        isFalse,
      );
      expect(calls, ['choose', 'choose', 'save']);
      expect(draft.article, existing);
      expect(notices, isEmpty);
      expect(flow.selectingDocument, isFalse);
    },
  );

  test(
    'a target response is discarded after the conversation scope changes',
    () async {
      final staging = flow.stage(
        (action: AgentWorkspaceArticleAction.insert, source: source),
        conversation: conversation,
        owner: owner,
      );
      await Future<void>.delayed(Duration.zero);
      expect(calls, ['choose', '/api/v1/documents/doc%2F1']);
      isCurrent = false;
      api.detail.complete({'id': 'doc/1', 'title': '页面甲', 'revision': 7});

      expect(await staging, isFalse);
      expect(draft.article, isNull);
      expect(flow.selectingDocument, isFalse);
      expect(notices, isEmpty);
      expect(calls, ['choose', '/api/v1/documents/doc%2F1']);
    },
  );
}
