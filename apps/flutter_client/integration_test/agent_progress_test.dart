import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_screen.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('macOS Agent conversation keeps a resumed task compact', (
    tester,
  ) async {
    final api = _ProgressApi();
    addTearDown(api.events.close);
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(body: AgentScreen(api: api)),
      ),
    );
    await _renderUpdates(tester);
    await tester.tap(find.text('图表讨论'));
    final toggle = find.byKey(const ValueKey('agent-execution-toggle'));
    await _renderUpdates(tester);
    expect(toggle, findsOneWidget);
    expect(api.historyReads, 0);
    expect(find.textContaining('模型输出不完整'), findsNothing);
    expect(find.textContaining('provide_final_answer'), findsNothing);

    final headerY = tester.getTopLeft(toggle).dy;
    await tester.tap(toggle);
    await _renderUpdates(tester);
    expect(tester.getTopLeft(toggle).dy, closeTo(headerY, 1));
    expect(api.historyReads, 1);
    double previous = double.negativeInfinity;
    for (var i = 1; i <= 16; i++) {
      final path = find.text('assets/example-$i.html');
      expect(path, findsOneWidget);
      final y = tester.getTopLeft(path).dy;
      expect(y, greaterThan(previous));
      previous = y;
    }
    expect(find.textContaining('展开更早'), findsNothing);
    api.finish();
    await _renderUpdates(tester);
    expect(find.text('已思考'), findsOneWidget);
    expect(find.text('assets/example-1.html'), findsOneWidget);
    await tester.ensureVisible(toggle);
    await tester.tap(toggle);
    await _renderUpdates(tester);
    expect(find.text('assets/example-16.html'), findsNothing);
    final list = find.byKey(const ValueKey('agent-message-stream'));
    await tester.drag(list, const Offset(0, -5000));
    await tester.pumpAndSettle();
    final sources = find.byKey(const ValueKey('agent-sources-toggle'));
    final sourceY = tester.getTopLeft(sources).dy;
    await tester.tap(sources);
    await _renderUpdates(tester);
    expect(find.text('第 1 份访谈笔记及其参考文献和访谈纪要'), findsOneWidget);
    expect(tester.getTopLeft(sources).dy, closeTo(sourceY, 1));
    expect(find.byKey(const ValueKey('agent-jump-to-latest')), findsOneWidget);
    await tester.pumpWidget(const SizedBox.shrink());
  });
}

// The live progress indicator keeps scheduling frames while the task runs.
Future<void> _renderUpdates(WidgetTester tester) async {
  for (var frame = 0; frame < 12; frame++) {
    await tester.pump(const Duration(milliseconds: 40));
  }
}

class _ProgressApi extends ApiClient {
  _ProgressApi() : super(origin: Uri.parse('http://localhost'));
  final events = StreamController<List<int>>.broadcast();
  int historyReads = 0;
  final task = {
    'id': 'charts',
    'conversationId': 'conversation',
    'goal': '画几张图来讲解',
    'goalRevision': 1,
    'status': 'running',
    'currentAction': 'read_file',
    'toolCalls': 16,
    'deliveries': [
      {
        'label': '回答用户问题',
        'required': true,
        'status': 'incomplete',
        'reason': 'model_output_incomplete',
        'nextAction': 'provide_final_answer',
      },
    ],
  };

  @override
  Stream<List<int>> stream(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) => events.stream;

  void finish() {
    final event = {
      'schemaVersion': 2,
      'sequence': 1,
      'eventId': 'finished',
      'conversationId': 'conversation',
      'taskId': 'charts',
      'kind': 'result',
      'payload': {
        'task': {
          ...task,
          'status': 'completed',
          'answer': List.generate(32, (i) => '研究结论第 ${i + 1} 段。').join('\n\n'),
          'materials': [
            for (var i = 1; i <= 30; i++)
              {
                'id': 'source-$i',
                'title': '第 $i 份访谈笔记及其参考文献和访谈纪要',
                'readCharacters': 10,
              },
          ],
          'deliveries': [],
        },
      },
    };
    events.add(utf8.encode('event: result\ndata: ${jsonEncode(event)}\n\n'));
  }

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    final conversation = {
      'id': 'conversation',
      'title': '图表讨论',
      'updatedAt': DateTime.now().toUtc().toIso8601String(),
    };
    if (path.endsWith('/conversations')) return [conversation];
    if (path.endsWith('/snapshot')) {
      return {
        'conversation': conversation,
        'tasks': [task],
        'sequence': 0,
      };
    }
    if (path.endsWith('/execution-items')) {
      historyReads++;
      return {
        'items': [
          for (var i = 16; i >= 1; i--)
            {
              'id': 'step-$i',
              'taskId': 'charts',
              'kind': 'tool',
              'name': 'read_file',
              'status': 'completed',
              'preview': '读取 · /workspace/assets/example-$i.html',
              'startedAt': '2026-11-30T00:00:00Z',
              'revision': 1,
            },
        ],
      };
    }
    if (path.endsWith('/model-profiles') || path.endsWith('/model-providers')) {
      return {'revision': 1, 'items': []};
    }
    return [];
  }
}
