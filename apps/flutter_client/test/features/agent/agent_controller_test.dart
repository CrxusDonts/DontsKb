import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_controller.dart';
import 'package:dontskb_client/features/agent/agent_workflow.dart';

class FakeApi extends ApiClient {
  FakeApi() : super(origin: Uri.parse('http://localhost'));
  final calls = <String>[];
  Object? lastBody;
  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    calls.add(path);
    if (path.endsWith('/snapshot')) {
      return {
        'conversation': {'id': 'c'},
        'sequence': 0,
        'tasks': [],
      };
    }
    if (path.endsWith('/model-profiles')) {
      return {
        'revision': 4,
        'items': [
          {
            'id': 'p',
            'enabled': true,
            'archived': false,
            'revision': 2,
            'configurationVersionId': 'v',
          },
        ],
      };
    }
    if (path.endsWith('/model')) return {'revision': 3, 'selection': null};
    if (path.endsWith('/proposals/p')) {
      return {
        'proposal': {
          'id': 'p',
          'digest': 'd',
          'status': 'applied',
          'receipt': {'targetId': 'doc'},
        },
      };
    }
    return null;
  }

  @override
  Stream<List<int>> stream(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) => const Stream.empty();
  @override
  Future<Object?> put(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    calls.add(path);
    lastBody = data;
    return {'revision': 4, 'selection': (data as Map)['selection']};
  }

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    calls.add(path);
    lastBody = data;
    throw const ApiException(message: 'offline');
  }
}

class RejectedTaskApi extends FakeApi {
  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    lastBody = data;
    throw const ApiException(
      message: 'revision changed',
      statusCode: 409,
      code: 'revision_conflict',
    );
  }
}

class DefaultModelAdmissionApi extends FakeApi {
  final submittedRevisions = <Object?>[];
  int revision = 0;

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path.endsWith('/model')) {
      return revision == 0
          ? null
          : {
              'revision': revision,
              'selection': {'profileId': 'p'},
            };
    }
    return super.get(path, query: query, cancelToken: cancelToken);
  }

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    final expected = (data as Map)['expectedSelectionRevision'];
    submittedRevisions.add(expected);
    if (expected != revision) {
      throw const ApiException(
        message: '会话模型修订已变化',
        code: 'revision_conflict',
        statusCode: 409,
      );
    }
    if (revision == 0) revision = 1;
    return {'id': 'task-${submittedRevisions.length}'};
  }
}

void main() {
  test(
    'first task refreshes the Java-assigned default model revision',
    () async {
      final api = DefaultModelAdmissionApi();
      final controller = AgentController(api);
      await controller.select('c');
      await controller.loadModels();

      expect(await controller.submit('第一条任务'), isTrue);
      expect(await controller.submit('同一会话的第二条任务'), isTrue);
      expect(api.submittedRevisions, [0, 1]);
      controller.dispose();
    },
  );

  test('workflow retries use exactly the frozen source and revision', () async {
    final api = FakeApi();
    final vm = AgentController(api);
    await vm.select('c');
    const source = OrganizeCapture('capture', 7, providedText: '用户补充的正文');
    expect(await vm.submit('整理', workflow: source), isFalse);
    final submitted = Map<String, dynamic>.from(api.lastBody as Map);
    expect(submitted['workflow'], {
      'type': 'organize_capture',
      'captureId': 'capture',
      'captureRevision': 7,
      'sourceMode': 'provided_text',
      'providedText': '用户补充的正文',
    });
    expect(submitted.containsKey('contextCaptureIds'), isFalse);
    final callCount = api.calls.length;
    expect(
      await vm.submit('整理', workflow: const OrganizeCapture('capture', 8)),
      isFalse,
    );
    expect(api.calls.length, callCount);
    expect(await vm.submit('整理', workflow: source), isFalse);
    expect(api.lastBody, submitted);
    vm.dispose();
  });

  test('a diagram workflow cannot mix execution attachments', () async {
    final api = FakeApi();
    final vm = AgentController(api);
    await vm.select('c');
    const diagram = ReplaceArticleDiagram('article', 3, 'diagram');
    expect(
      await vm.submit('重画', workflow: diagram, inputAssetIds: ['asset']),
      isFalse,
    );
    expect(api.lastBody, isNull);
    expect(await vm.submit('重画', workflow: diagram), isFalse);
    expect((api.lastBody as Map)['workflow'], {
      'type': 'replace_article_diagram',
      'documentId': 'article',
      'baseRevision': 3,
      'blockId': 'diagram',
    });
    vm.dispose();
  });

  test('model selection sends catalog and selection revisions', () async {
    final api = FakeApi();
    final vm = AgentController(api);
    await vm.select('c');
    await vm.loadModels();
    await vm.chooseModel('p');
    expect((api.lastBody as Map)['baseSelectionRevision'], 3);
    expect(((api.lastBody as Map)['selection'] as Map)['catalogRevision'], 4);
    vm.dispose();
  });
  test(
    'submission retains selected context and original model revision on retry',
    () async {
      final api = FakeApi();
      final vm = AgentController(api);
      await vm.select('c');
      await vm.loadModels();
      await vm.submit(
        '问题',
        documentId: 'd',
        captureId: 'c1',
        documentIds: ['d', 'd2'],
        skillIds: ['skill'],
      );
      final first = Map<String, dynamic>.from(api.lastBody as Map);
      expect(first['contextDocumentIds'], ['d', 'd2']);
      expect(first['contextCaptureIds'], ['c1']);
      expect(first['skillIds'], ['skill']);
      vm.conversationModel = {'revision': 99};
      await vm.submit(
        '问题',
        documentId: 'd',
        captureId: 'c1',
        documentIds: ['d', 'd2'],
        skillIds: ['skill'],
      );
      expect(api.lastBody, first);
      vm.dispose();
    },
  );
  test(
    'attachment IDs and original request are retained after unknown outcome',
    () async {
      final api = FakeApi();
      final vm = AgentController(api);
      await vm.select('c');
      await vm.loadModels();
      expect(await vm.submit('附件任务', inputAssetIds: ['asset-1']), isFalse);
      final first = Map<String, dynamic>.from(api.lastBody as Map);
      expect(first['executionInputs'], {
        'inputAssetIds': ['asset-1'],
      });
      expect(vm.hasUnresolvedSubmission, isTrue);
      expect(await vm.submit('附件任务', inputAssetIds: ['asset-2']), isFalse);
      expect(api.lastBody, first);
      expect(await vm.submit('附件任务', inputAssetIds: ['asset-1']), isFalse);
      expect(api.lastBody, first);
      vm.dispose();
    },
  );
  test('definite revision conflict releases frozen input', () async {
    final api = RejectedTaskApi();
    final vm = AgentController(api);
    await vm.select('c');
    await vm.loadModels();
    expect(await vm.submit('问题', inputAssetIds: ['asset']), isFalse);
    expect(vm.hasUnresolvedSubmission, isFalse);
    vm.dispose();
  });
  test('unknown approval is checked against authoritative receipt', () async {
    final api = FakeApi();
    final vm = AgentController(api);
    final proposal = {'id': 'p', 'digest': 'd', 'status': 'pending'};
    await vm.decide(proposal, 'confirm');
    expect(vm.hasPendingDecision('p'), isTrue);
    final result = await vm.checkDecision(proposal);
    expect((result['proposal'] as Map)['status'], 'applied');
    expect(vm.hasPendingDecision('p'), isFalse);
    expect(api.calls.any((path) => path.contains('/operations/')), isTrue);
    vm.dispose();
  });
}
