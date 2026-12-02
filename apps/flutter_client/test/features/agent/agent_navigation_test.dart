import 'dart:async';

import 'package:dio/dio.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_composer_model.dart';
import 'package:dontskb_client/features/agent/agent_composer_submission.dart';
import 'package:dontskb_client/features/agent/agent_controller.dart';
import 'package:dontskb_client/features/agent/agent_conversation_draft.dart';
import 'package:dontskb_client/features/agent/agent_conversation_navigation.dart';
import 'package:dontskb_client/features/agent/agent_input_files.dart';
import 'package:dontskb_client/features/agent/agent_input_uploads.dart';
import 'package:dontskb_client/features/agent/agent_proposal_flow.dart';
import 'package:dontskb_client/features/agent/agent_reference_navigation.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';

class _NavigationApi extends ApiClient {
  _NavigationApi() : super(origin: Uri.parse('http://localhost'));

  final reads = <Completer<Object?>>[];

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path.endsWith('/snapshot')) {
      final read = Completer<Object?>();
      reads.add(read);
      return read.future;
    }
    return {'revision': 1, 'items': <Object>[]};
  }

  @override
  Stream<List<int>> stream(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) => const Stream.empty();
}

void main() {
  late _NavigationApi api;
  late AgentController controller;
  late AgentConversationDraft draft;
  late AgentConversationNavigation navigation;

  setUp(() {
    api = _NavigationApi();
    controller = AgentController(api);
    draft = AgentConversationDraft(accountScoped: false, owner: null);
    final uploads = AgentInputUploads(
      upload: ({
        required filename,
        required mimeType,
        required bytes,
        required operationId,
      }) async => throw StateError('Unexpected upload'),
    );
    final files = AgentInputFiles(
      controller: controller,
      uploads: uploads,
      account: () => null,
      canAttach: () => false,
      onNotice: (_) {},
    );
    final submission = AgentComposerSubmission(
      controller: controller,
      draft: draft,
      uploads: uploads,
      onNotice: (_) {},
      onReadyForInput: () {},
    );
    final model = AgentComposerModel(controller);
    navigation = AgentConversationNavigation(
      controller: controller,
      draft: draft,
      submission: submission,
      files: files,
      model: model,
      account: () => null,
      dismissQuickMenu: () {},
      onNotice: (_) {},
    );
    addTearDown(() {
      navigation.dispose();
      model.dispose();
      submission.dispose();
      files.dispose();
      uploads.dispose();
      draft.dispose();
      controller.dispose();
    });
  });

  test(
    'an earlier read of the same conversation cannot finish the switch',
    () async {
      draft.restore('saved', null);
      draft.input.text = '会话草稿';
      draft.remember('saved', null);
      draft.restore(null, null);
      draft.input.text = '新对话草稿';

      final first = navigation.select('saved');
      final latest = navigation.select('saved');
      expect(api.reads, hasLength(2));

      const snapshot = {
        'conversation': {'id': 'saved'},
        'tasks': <Object>[],
        'sequence': 0,
      };
      api.reads.first.complete(snapshot);
      expect(await first, isFalse);
      expect(navigation.switching, isTrue);
      expect(draft.input.text, '新对话草稿');

      api.reads.last.complete(snapshot);
      expect(await latest, isTrue);
      expect(navigation.switching, isFalse);
      expect(draft.input.text, '会话草稿');

      navigation.startNew();
      expect(controller.id, isNull);
      expect(draft.input.text, '新对话草稿');
    },
  );

  testWidgets('work references dispatch to their matching destinations', (
    tester,
  ) async {
    final opened = <Object>[];
    final proposals = AgentProposalFlow(
      controller: controller,
      draft: draft,
      isScopeCurrent: navigation.matchesScope,
      openInWorkspace: (_, _) async {},
      reviewActions: () => (
        beforeDocumentWrite: null,
        onOpenDocument: null,
        onBusinessApplied: null,
      ),
      canAdjust: () => false,
      onNotice: (_) {},
      focusComposer: () {},
    );
    final references = AgentReferenceNavigation(
      api: () => api,
      controller: controller,
      navigation: navigation,
      proposals: proposals,
      openWorkspace: (task, {outputId, outputVersion, filePath}) async {
        opened.add((task, outputId, filePath));
      },
      openDocument: () =>
          (id) => opened.add(('document', id)),
      scrollToTask: (id) => opened.add(('task', id)),
    );
    late BuildContext host;
    await tester.pumpWidget(
      Builder(
        builder: (context) {
          host = context;
          return const SizedBox.shrink();
        },
      ),
    );

    references.open(host, {
      'refType': 'output',
      'sourceTaskId': 'one',
      'outputId': 'artifact',
      'relativePath': 'artifact.md',
    });
    references.open(host, {
      'refType': 'output',
      'sourceTaskId': 'two',
      'relativePath': 'result.md',
    });
    references.open(host, {'refType': 'document', 'documentId': 'doc'});
    references.open(host, {'refType': 'task', 'taskId': 'three'});
    references.open(host, {'refType': 'document', 'documentId': ''});

    expect(opened, [
      ('one', 'artifact', null),
      ('two', null, 'result.md'),
      ('document', 'doc'),
      ('task', 'three'),
    ]);
  });
}
