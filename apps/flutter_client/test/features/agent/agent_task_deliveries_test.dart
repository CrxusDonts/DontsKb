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
