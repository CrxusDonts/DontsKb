import 'package:dontskb_client/features/agent/agent_task_deliveries.dart';
import 'package:flutter_test/flutter_test.dart';

const unfinished = {
  'deliveryId': 'answer',
  'kind': 'answer',
  'label': '回答用户问题',
  'required': true,
  'status': 'incomplete',
  'reason': 'model_output_incomplete',
  'nextAction': 'provide_final_answer',
};

void main() {
  test(
    'distinct document operations remain reachable even on the same article',
    () {
      const ref = {'refType': 'document', 'documentId': 'doc', 'revision': 4};
      const receipt = {
        'targetId': 'doc',
        'revision': 4,
        'action': 'document_edit',
        'operationId': 'op',
      };
      const proposal = {
        'kind': 'document_edit',
        'status': 'applied',
        'targetId': 'doc',
        'deliveryId': 'primary',
        'receipt': receipt,
      };
      const exact = {
        'kind': 'document_edit',
        'status': 'delivered',
        'deliveryId': 'primary',
        'receiptOperationId': 'op',
        'ref': ref,
      };
      final group = AgentTaskDeliveries.fromTask({
        'proposals': [proposal],
        'deliveries': [
          {...exact, 'label': 'duplicate'},
          {...exact, 'label': 'another delivery', 'deliveryId': 'other'},
          {
            ...exact,
            'label': 'another operation',
            'receiptOperationId': 'other',
          },
          {
            ...exact,
            'label': 'another revision',
            'ref': {...ref, 'revision': 5},
          },
          {
            ...exact,
            'label': 'another target',
            'ref': {...ref, 'documentId': 'other'},
          },
          {...exact, 'label': 'another action', 'kind': 'document_create'},
        ],
      });
      expect(group.workRefs.map((item) => item['label']), [
        'another delivery',
        'another operation',
        'another revision',
        'another target',
        'another action',
      ]);
    },
  );

  test('an edit receipt must confirm the target of the proposed edit', () {
    const receipt = {
      'action': 'document_edit',
      'operationId': 'op',
      'targetId': 'written',
      'revision': 2,
    };
    final proposal = {
      'kind': 'document_edit',
      'status': 'applied',
      'receipt': receipt,
    };
    expect(appliedArticleRef({...proposal, 'targetId': 'expected'}), isNull);
    expect(appliedArticleRef(proposal), isNull);
    expect(
      appliedArticleRef({...proposal, 'targetId': 'written'})?['documentId'],
      'written',
    );
    expect(
      appliedArticleRef({
        ...proposal,
        'kind': 'document_create',
        'receipt': {...receipt, 'action': 'document_create'},
      })?['documentId'],
      'written',
    );
  });

  test(
    'only an exact required delivered output is primary among multiple files',
    () {
      const output = {
        'id': 'first',
        'role': 'output',
        'fileName': 'one.md',
        'version': 3,
        'sha256': 'abc',
        'relativePath': 'outputs/one.md',
      };
      const other = {
        'id': 'second',
        'role': 'output',
        'fileName': 'two.md',
        'version': 2,
        'relativePath': 'outputs/two.md',
      };
      const ref = {
        'refType': 'output',
        'sourceTaskId': 'task',
        'outputId': 'first',
        'version': 3,
        'sha256': 'abc',
      };
      const delivery = {
        'kind': 'output',
        'status': 'delivered',
        'required': true,
      };
      AgentTaskDeliveries group(List<Map<String, dynamic>> refs) =>
          AgentTaskDeliveries.fromTask({
            'id': 'task',
            'status': 'completed',
            'workspaceOutputs': [output, other],
            'deliveries': [
              for (final r in refs) {...delivery, 'ref': r},
            ],
          });
      expect(group([ref]).primaryFile?.name, 'one.md');
      expect(
        group([
          ref,
          {
            'refType': 'output',
            'sourceTaskId': 'task',
            'outputId': 'second',
            'version': 2,
          },
        ]).primaryFile,
        isNull,
      );
      for (final mismatch in [
        {'sourceTaskId': 'another'},
        {'version': 2},
        {'sha256': 'other'},
      ]) {
        expect(
          group([
            {...ref, ...mismatch},
          ]).primaryFile,
          isNull,
        );
      }
    },
  );

  test(
    'keeps research_check_failed distinct from answer_citations_unverified',
    () {
      AgentTaskDeliveries state(
        String blocker,
        List<Map<String, dynamic>> items,
      ) => AgentTaskDeliveries.fromTask({
        'status': 'blocked',
        'blocker': blocker,
        'deliveries': items,
      });
      final research = state('research_check_failed', [
        {...unfinished, 'reason': 'research_check_failed'},
      ]);
      expect(research.gapMessage, startsWith('研究结果尚未核实。'));
      expect(research.gapMessage, isNot(contains('回答中的引用缺少阅读记录')));
      final citation = state('answer_citations_unverified', [
        {...unfinished, 'reason': 'answer_citations_unverified'},
      ]);
      expect(citation.gapMessage, startsWith('回答中的引用缺少阅读记录。'));
      expect(citation.gapMessage, isNot(contains('研究结果尚未核实')));
    },
  );

  test('a reported output limit keeps the original task resumable', () {
    final state = AgentTaskDeliveries.fromTask({
      'status': 'blocked',
      'blocker': 'model_output_limit',
      'canResume': true,
      'deliveries': [unfinished],
    });
    expect(state.gapMessage, contains('模型已达到单次输出上限'));
    expect(state.canResume, isTrue);
    expect(state.gapMessage, contains('回答用户问题（未完成）'));
    expect(state.gapMessage, isNot(contains('模型输出不完整')));
  });
  test('timeout distinguishes missing evidence, zero saves, and a saved segment without labels', () {
    String? message([Map<String, dynamic>? progress]) =>
        AgentTaskDeliveries.fromTask({
          'status': 'blocked',
          'blocker': 'model_request_timeout',
          'editProgress': progress,
        }).gapMessage;
    expect(message(), '等待模型响应超时，任务已暂停。');
    expect(
      message({'savedSegments': 0, 'readBeforeSave': true}),
      '等待模型响应超时，任务已暂停。\n本次已读取文章，尚无文章修改的保存回执。',
    );
    expect(
      message({'savedSegments': 0, 'nextSegmentLabel': '概览'}),
      endsWith('当前编辑目标尚无分段保存回执。下一段是「概览」。'),
    );
    expect(message({'savedSegments': 1}), endsWith('已保存 1 段。'));
    const saved = {
      'savedSegments': 2,
      'documentId': 'article-a',
      'nextSegmentLabel': '异常恢复',
    };
    expect(
      message({...saved, 'nextDocumentId': 'article-b'}),
      endsWith('另一篇文章的下一段是「异常恢复」。'),
    );
    expect(
      message({...saved, 'nextDocumentId': 'article-a'}),
      isNot(contains('另一篇文章')),
    );
  });
  for (final status in [
    'queued',
    'running',
    'stopping',
    'waiting_confirmation',
  ]) {
    test(
      '$status never interprets an earlier assessment as a delivery warning',
      () {
        final state = AgentTaskDeliveries.fromTask({
          'status': status,
          'blocker': 'model_output_incomplete',
          'proposals': [
            {'status': 'applied'},
          ],
          'deliveries': [unfinished],
        });
        expect(state.gapMessage, isNull);
        expect(state.canResume, isFalse);
      },
    );
  }

  test(
    'blocked task exposes one readable reason and keeps multiple real gaps',
    () {
      final state = AgentTaskDeliveries.fromTask({
        'status': 'blocked',
        'blocker': 'model_output_incomplete',
        'canResume': true,
        'deliveries': [
          unfinished,
          {
            'label': '汇总表格',
            'required': true,
            'status': 'incomplete',
            'reason': 'internal_failure',
            'nextAction': 'custom_tool',
          },
          {'label': '可选文件', 'required': false, 'status': 'failed'},
          {'label': '待审提案', 'required': true, 'status': 'pending_approval'},
        ],
      });
      expect(state.gapMessage, contains('模型输出不完整'));
      expect('模型输出不完整'.allMatches(state.gapMessage!), hasLength(1));
      expect(state.gapMessage, contains('回答用户问题（未完成）'));
      expect(state.gapMessage, contains('汇总表格（未完成）'));
      expect(
        state.gapMessage,
        isNot(
          contains(
            RegExp(
              'provide_final_answer|internal_failure|custom_tool|可选文件|待审提案',
            ),
          ),
        ),
      );
      expect(state.canResume, isTrue);
    },
  );

  test('uses stable reasons for both unpublished and missing outputs', () {
    final state = AgentTaskDeliveries.fromTask({
      'status': 'blocked',
      'blocker': 'partial_delivery',
      'deliveries': [
        {
          'kind': 'output',
          'label': '草稿文件',
          'required': true,
          'status': 'draft',
          'reason': 'output_unpublished',
        },
        {
          'kind': 'output',
          'label': '缺失文件',
          'required': true,
          'status': 'incomplete',
          'reason': 'output_missing',
        },
      ],
    });

    expect(state.gapMessage, contains('文件尚未正式发布'));
    expect(state.gapMessage, contains('尚未生成所需文件'));
  });

  test('blocked delivery respects the server resume permission', () {
    final state = AgentTaskDeliveries.fromTask({
      'status': 'blocked',
      'canResume': false,
      'deliveries': [unfinished],
    });
    expect(state.gapMessage, isNotNull);
    expect(state.canResume, isFalse);
  });

  test('cancelled delivery shows only retained content and terminal gaps', () {
    final task = {
      'status': 'cancelled',
      'deliveries': [
        {...unfinished, 'status': 'pending'},
        {...unfinished, 'kind': 'output', 'label': '报告文件', 'status': 'pending'},
      ],
    };
    final empty = AgentTaskDeliveries.fromTask(task);
    expect(empty.gapMessage, contains('已停止 · 尚未生成回答'));
    expect(empty.gapMessage, isNot(contains('回答用户问题')));
    expect(empty.gapMessage, contains('报告文件（未完成）'));
    expect(empty.gapIsDanger, isFalse);
    final partial = AgentTaskDeliveries.fromTask({
      ...task,
      'currentText': '部分回答',
    });
    expect(partial.gapMessage, contains('已保留生成的回答'));
    final unknown = AgentTaskDeliveries.fromTask({
      ...task,
      'canResume': true,
      'deliveries': [
        {...unfinished, 'kind': 'output', 'status': 'unknown'},
      ],
    });
    expect(unknown.gapMessage, contains('外部操作结果尚未核实'));
    expect(unknown.canResume, isFalse);
    expect(unknown.gapIsDanger, isTrue);
  });

  test('stopped or unverified delivery cannot use the resume action', () {
    expect(
      AgentTaskDeliveries.fromTask({
        'status': 'cancelled',
        'deliveries': [unfinished],
      }).canResume,
      isFalse,
    );
    expect(
      AgentTaskDeliveries.fromTask({
        'status': 'blocked',
        'deliveries': [
          {...unfinished, 'status': 'unknown'},
        ],
      }).canResume,
      isFalse,
    );
  });
}
