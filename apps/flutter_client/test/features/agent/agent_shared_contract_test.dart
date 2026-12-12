import 'dart:convert';
import 'dart:io';

import 'package:dontskb_client/features/agent/agent_protocol.dart';
import 'package:dontskb_client/features/agent/rich_blocks/rich_block_schema.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  final example = jsonDecode(
    File('../../docs/examples/agent-edit.json').readAsStringSync(),
  );
  final initial = AgentSnapshot.fromJson(example['snapshot']['data']);
  final id = initial.conversation['id'] as String;
  final events = example['events'] as List;
  for (final receiptAt in [40, 43, 50]) {
    test('replay edit with receipt at sequence $receiptAt', () async {
      var state = initial;
      final receipt =
          example['send']['response']['data'] as Map<String, dynamic>;
      if (receiptAt == state.sequence) {
        state = state.withAcceptedMessages(receipt);
      }
      final frames = Stream<List<int>>.fromIterable(
        events.map(
          (v) => utf8.encode(
            'id:${v["sequence"]}\nevent:${v["kind"]}\ndata:${jsonEncode(v)}\n\n',
          ),
        ),
      );
      final results = <int>[];
      await for (final event in parseAgentEvents(frames, id)) {
        state = state.apply(event);
        if (event.sequence == receiptAt) {
          state = state.withAcceptedMessages(receipt);
        }
        if (event.sequence == 45) {
          expect(event.kind, 'approval');
          expect(state.tasks.single['status'], 'queued');
          expect(state.tasks.single['proposals'], [
            example['confirm']['response']['data'],
          ]);
        }
        if (event.kind == 'result') results.add(event.sequence);
      }
      expect(results, [50]);
      expect(state.sequence, 50);
      expect(state.messages, hasLength(1));
      expect(state.tasks.single['status'], 'completed');
      expect(state.tasks.single['answer'], '已保存第 8 版，时序图保持不变。');
    });
  }

  test('ignore duplicates but resync gaps', () {
    final first = AgentEvent.fromJson(events.first, id);
    final next = initial.apply(first);
    expect(next.apply(first).sequence, next.sequence);
    expect(
      () => initial.apply(AgentEvent.fromJson(events[1], id)),
      throwsA(isA<ResyncRequired>()),
    );
  });

  final limits = jsonDecode(
    File('../../contracts/agent/rich-blocks.json').readAsStringSync(),
  ) as List;
  for (final example in limits) {
    test('shared ${example["language"]}.${example["field"]} limits', () {
      final max = example['max'] as int;
      for (final n in [0, 1, max, max + 1]) {
        final body = {
          ...example['base'] as Map,
          example['field']: List.filled(n, example['item']),
        };
        final parsed = parseRichBlock(example['language'], jsonEncode(body));
        expect(parsed is RichBlockParseFailure, n == 0 || n > max);
      }
    });
  }
}
