import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_controller.dart';
import 'package:dontskb_client/features/agent/agent_task_proposal_summary.dart';

// ApiClient returns the envelope's data; these fixtures match AgentProposalDetail
// and AgentProposal, not a second {code, desc, data} envelope.
class ApprovalApi extends ApiClient {
  ApprovalApi() : super(origin: Uri.parse('http://localhost'));
  final requests = <({String path, Map<String, dynamic> body})>[];
  bool loseFirstConfirmation = false;
  Map<String, dynamic>? confirmed;
  static const digest =
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

  Map<String, dynamic> proposal(
    String id,
    String kind,
    String status, {
    Map<String, dynamic>? receipt,
  }) => {
    'id': id,
    'taskId': 'task',
    'kind': kind,
    'targetId': kind == 'user_input' ? id : 'document',
    'baseRevision': 1,
    'goalRevision': 1,
    'summary': '审阅',
    'digest': digest,
    'status': status,
    'expiresAt': '2030-01-01T00:00:00Z',
    'receipt': ?receipt,
  };
  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path.endsWith('/proposals/question')) {
      return {
        'proposal': proposal('question', 'user_input', 'pending'),
        'beforeTitle': '',
        'beforeMarkdown': '',
        'afterTitle': null,
        'afterMarkdown': '',
        'beforeContent': null,
        'afterContent': null,
        'changedBlockIds': [],
        'warnings': [],
        'artifacts': [],
        'userInput': {
          'title': '请选择',
          'context': null,
          'response': null,
          'questions': [
            {
              'id': 'q1',
              'prompt': '范围？',
              'selectionMode': 'single',
              'required': true,
              'allowCustomInput': true,
              'customInputPlaceholder': null,
              'options': [
                {
                  'id': 'o1',
                  'label': '全部',
                  'description': null,
                  'recommended': false,
                },
              ],
            },
          ],
        },
      };
    }
    if (path.endsWith('/proposals/edit')) {
      return {
        'proposal': confirmed ?? proposal('edit', 'document_edit', 'pending'),
      };
    }
    return null;
  }

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    final body = Map<String, dynamic>.from(data as Map);
    requests.add((path: path, body: body));
    final isQuestion = path.endsWith('/question/respond');
    final receipt = {
      'action': isQuestion ? 'user_input' : 'document_edit',
      'targetId': isQuestion ? 'question' : 'document',
      'operationId': body['operationId'],
      'revision': 2,
      'resultHash': 'hash',
      'changedBlockIds': <String>[],
    };
    final result = proposal(
      isQuestion ? 'question' : 'edit',
      isQuestion ? 'user_input' : 'document_edit',
      'applied',
      receipt: receipt,
    );
    if (!isQuestion) {
      confirmed = result;
      if (loseFirstConfirmation) {
        loseFirstConfirmation = false;
        throw const ApiException(message: 'connection lost');
      }
    }
    return result;
  }
}

void main() {
  test('service action title names only targets supported by the frozen parameters', () {
    String? title(String tool, String body) => agentServiceActionTitle({
      'beforeTitle': '连接 / $tool',
      'afterMarkdown': body,
    });
    expect(
      title(
        'issue_write',
        '{"owner":"example","repo":"notes","method":"create"}',
      ),
      '在 example/notes 创建 Issue',
    );
    expect(
      title(
        'issue_write',
        '{"owner":"example","repo":"notes","method":"update","issue_number":7}',
      ),
      '在 example/notes 更新 Issue #7',
    );
    expect(title('other', '{"title":"补充记录"}'), '连接 / other');
    expect(title('issue_write', 'unstructured'), '连接 / issue_write');
  });

  test(
    'ASK posts structured answers and receives a formal user input receipt',
    () async {
      final api = ApprovalApi();
      final vm = AgentController(api);
      final detail = await vm.proposal('question');
      final proposal = Map<String, dynamic>.from(detail['proposal'] as Map);
      final answers = [
        {
          'questionId': 'q1',
          'selectedOptionIds': ['o1'],
          'customText': '补充',
        },
      ];
      expect(await vm.decide(proposal, 'respond', answers: answers), isTrue);
      final request = api.requests.single;
      expect(request.path, '/api/v1/agent/proposals/question/respond');
      expect(request.body['digest'], ApprovalApi.digest);
      expect(request.body['skipped'], false);
      expect(request.body['answers'], answers);
      expect(request.body['operationId'], matches(RegExp(r'^[0-9a-f-]{36}$')));
      expect(vm.hasPendingDecision('question'), isFalse);
      vm.dispose();
    },
  );
  test('document approval confirms with digest and reconciles lost response by receipt', () async {
    final api = ApprovalApi()..loseFirstConfirmation = true;
    final vm = AgentController(api);
    final proposal = api.proposal('edit', 'document_edit', 'pending');
    expect(await vm.decide(proposal, 'confirm'), isFalse);
    expect(vm.hasPendingDecision('edit'), isTrue);
    final request = api.requests.single;
    expect(request.path, '/api/v1/agent/proposals/edit/confirm');
    expect(request.body.keys.toSet(), {'operationId', 'digest'});
    expect(request.body['digest'], ApprovalApi.digest);
    final detail = await vm.checkDecision(proposal);
    final applied = Map<String, dynamic>.from(detail['proposal'] as Map);
    expect(applied['status'], 'applied');
    expect(
      (applied['receipt'] as Map)['operationId'],
      request.body['operationId'],
    );
    expect((applied['receipt'] as Map)['targetId'], 'document');
    expect(vm.hasPendingDecision('edit'), isFalse);
    vm.dispose();
  });
}
