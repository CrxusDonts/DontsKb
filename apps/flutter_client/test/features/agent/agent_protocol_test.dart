import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:dontskb_client/features/agent/agent_protocol.dart';

void main() {
  test('SSE decodes split UTF-8 and ignores heartbeats', () async {
    final bytes = utf8.encode(
      'event: heartbeat\ndata: {}\n\nevent: update\ndata: {"schemaVersion":1,"eventId":"e","conversationId":"c","taskId":"t","sequence":1,"kind":"message_delta","payload":{"messageId":"m","text":"你好"}}\n\n',
    );
    final events = await parseAgentEvents(
      Stream.fromIterable([
        bytes.sublist(0, bytes.length - 5),
        bytes.sublist(bytes.length - 5),
      ]),
      'c',
    ).toList();
    expect(events.single.payload['text'], '你好');
  });
  test('Java SSE heartbeat without whitespace does not force resync', () async {
    const frames =
        'event:heartbeat\ndata:{"sequence":0}\n\n'
        'id:6\nevent:message_delta\ndata:{"schemaVersion":1,"eventId":"e6cb4948-c452-4b2e-b370-b70e52a55356","conversationId":"1d5e63c2-165f-43e3-85d9-0a93d94ca385","taskId":"9427f71e-9a88-4c31-95c6-f52c0e81b2e3","sequence":6,"occurredAt":"2026-11-23T06:03:59.656325Z","kind":"message_delta","payload":{"text":"合约回答：解释任务快照","messageId":"c647d999-34b3-4e44-b567-5445ffb1f0bf"}}\n\n';
    final events = await parseAgentEvents(
      Stream.value(utf8.encode(frames)),
      '1d5e63c2-165f-43e3-85d9-0a93d94ca385',
    ).toList();
    expect(events.single.sequence, 6);
    expect(events.single.payload['text'], '合约回答：解释任务快照');
  });
  test('execution summaries stay with their task and goal through snapshot recovery', () {
    Map<String, Object> task(int goalRevision, String id) => {
      'id': id,
      'conversationId': 'c',
      'goalRevision': goalRevision,
    };
    AgentSnapshot snapshot(
      int sequence,
      int goalRevision, {
      String conversation = 'c',
    }) => AgentSnapshot.fromJson({
      'conversation': {'id': conversation},
      'sequence': sequence,
      'tasks': [task(goalRevision, 't'), task(1, 'other')],
    });
    AgentEvent item(int sequence, String id) =>
        AgentEvent('c', 't', sequence, 'activity', {
          'executionItem': {'id': 'call', 'taskId': id, 'revision': 1},
        });
    final initial = snapshot(0, 1);
    expect(
      () => initial.apply(item(1, 'other')),
      throwsA(isA<ResyncRequired>()),
    );
    final active = initial.apply(item(1, 't'));
    final refreshed = active.apply(
      AgentEvent('c', 't', 2, 'task', {'task': task(1, 't')}),
    );
    final recovered = snapshot(5, 1).retainingActivityFrom(refreshed);
    expect(
      agentList(recovered.tasks.first['liveExecutionItems']).single['id'],
      'call',
    );
    expect(recovered.tasks.last['liveExecutionItems'], isNull);
    expect(
      snapshot(
        6,
        2,
      ).retainingActivityFrom(recovered).tasks.first['liveExecutionItems'],
      isNull,
    );
    expect(
      snapshot(
        6,
        1,
        conversation: 'other',
      ).retainingActivityFrom(recovered).tasks.first['liveExecutionItems'],
      isNull,
    );
    final revised = recovered.apply(
      AgentEvent('c', 't', 6, 'task', {'task': task(2, 't')}),
    );
    expect(revised.tasks.first['liveExecutionItems'], isNull);
  });
  test('thinking summaries retain whole UTF-8 scalars and stay in the same goal revision', () {
    AgentSnapshot snapshot(int sequence, int revision) =>
        AgentSnapshot.fromJson({
          'conversation': {'id': 'c'},
          'sequence': sequence,
          'tasks': [
            {'id': 't', 'conversationId': 'c', 'goalRevision': revision},
          ],
        });
    AgentEvent thinking(int sequence, String text) =>
        AgentEvent('c', 't', sequence, 'thinking_delta', {'text': text});
    final prefix = List.filled(65533, 'x').join();
    final state = snapshot(
      0,
      1,
    ).apply(thinking(1, prefix)).apply(thinking(2, '中📝'));
    final summary = state.tasks.single['thinkingSummary'] as String;
    expect(utf8.encode(summary), hasLength(65536));
    expect(summary, '$prefix中');
    expect(
      state.apply(thinking(3, '继续')).tasks.single['thinkingSummary'],
      summary,
    );
    expect(
      snapshot(
        5,
        1,
      ).retainingActivityFrom(state).tasks.single['thinkingSummary'],
      summary,
    );
    expect(
      snapshot(
        6,
        2,
      ).retainingActivityFrom(state).tasks.single['thinkingSummary'],
      isNull,
    );
  });
  test('workspace output and terminal events update task without full task payload', () {
    final state = AgentSnapshot.fromJson({
      'conversation': {'id': 'c'},
      'sequence': 0,
      'tasks': [
        {'id': 't', 'conversationId': 'c', 'goalRevision': 1},
      ],
    });
    AgentEvent event(int n, String kind, Map<String, dynamic> sandbox) =>
        AgentEvent.fromJson({
          'schemaVersion': 1,
          'eventId': 'e$n',
          'conversationId': 'c',
          'taskId': 't',
          'sequence': n,
          'kind': kind,
          'payload': {'sandbox': sandbox},
        }, 'c');
    final output = state.apply(
      event(1, 'workspace_output', {
        'output': {'id': 'o', 'relativePath': 'outputs/a', 'assetId': 'a'},
      }),
    );
    final command = output.apply(
      event(2, 'sandbox_command', {
        'command': {'callId': 'call', 'state': 'succeeded', 'stdout': 'ok'},
      }),
    );
    expect(
      (command.tasks.single['workspaceOutputs'] as List).single['assetId'],
      'a',
    );
    expect(
      (command.tasks.single['sandboxCommands'] as List).single['stdout'],
      'ok',
    );
  });
  test(
    'workspace event changing goal revision resyncs existing message history',
    () {
      final state = AgentSnapshot.fromJson({
        'conversation': {'id': 'c'},
        'sequence': 0,
        'tasks': [
          {
            'id': 't',
            'conversationId': 'c',
            'goalRevision': 1,
            'messageHistory': {'items': []},
          },
        ],
      });
      final event = AgentEvent.fromJson({
        'schemaVersion': 1,
        'eventId': 'e',
        'conversationId': 'c',
        'taskId': 't',
        'sequence': 1,
        'kind': 'workspace_output',
        'payload': {
          'task': {'id': 't', 'conversationId': 'c', 'goalRevision': 2},
          'sandbox': {
            'output': {'id': 'o', 'relativePath': 'outputs/a'},
          },
        },
      }, 'c');
      expect(() => state.apply(event), throwsA(isA<ResyncRequired>()));
    },
  );
  test('duplicate ignored and sequence gap requires resync', () {
    final state = AgentSnapshot.fromJson({
      'conversation': {'id': 'c'},
      'sequence': 1,
      'tasks': [
        {'id': 't', 'conversationId': 'c', 'goalRevision': 1},
      ],
    });
    AgentEvent event(int n) => AgentEvent.fromJson({
      'schemaVersion': 1,
      'eventId': 'e',
      'conversationId': 'c',
      'taskId': 't',
      'sequence': n,
      'kind': 'message_delta',
      'payload': {'messageId': 'm', 'text': 'a'},
    }, 'c');
    expect(state.apply(event(1)).sequence, 1);
    expect(() => state.apply(event(3)), throwsA(isA<ResyncRequired>()));
    expect(state.apply(event(2)).tasks.single['currentText'], 'a');
  });
}
