import 'dart:async';

import 'package:dio/dio.dart';
import 'package:dontskb_client/data/api_client.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:dontskb_client/features/agent/agent_quick_menu.dart';

class SearchApi extends ApiClient {
  SearchApi() : super(origin: Uri.parse('https://kb.invalid'));
  final requests = <String, Completer<Object?>>{};
  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) {
    if (path.endsWith('/context-documents')) {
      return requests
          .putIfAbsent('${query!['q']}', () => Completer<Object?>())
          .future;
    }
    return Future.value({'items': []});
  }
}

class SkillApi extends ApiClient {
  SkillApi() : super(origin: Uri.parse('https://kb.invalid'));
  int calls = 0;
  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    calls++;
    return [
      {'id': 's', 'name': '写作', 'description': '写笔记'},
    ];
  }
}

void main() {
  testWidgets('out-of-order searches cannot replace current candidates', (
    tester,
  ) async {
    final api = SearchApi(), text = TextEditingController();
    final menu = AgentQuickMenu(api, text);
    text.value = const TextEditingValue(
      text: '@a',
      selection: TextSelection.collapsed(offset: 2),
    );
    await tester.pump(const Duration(milliseconds: 150));
    text.value = const TextEditingValue(
      text: '@ab',
      selection: TextSelection.collapsed(offset: 3),
    );
    await tester.pump(const Duration(milliseconds: 150));
    api.requests['ab']!.complete([
      {'id': 'new', 'title': '新'},
    ]);
    await tester.pump();
    expect(menu.items.single.id, 'new');
    api.requests['a']!.complete([
      {'id': 'old', 'title': '旧'},
    ]);
    await tester.pump();
    expect(menu.items.single.id, 'new');
    menu.dispose();
    text.dispose();
  });
  testWidgets('skill cache reuses results and separates owners', (
    tester,
  ) async {
    final api = SkillApi();
    var owner = 'a';
    final cache = AgentSkillCache(api, owner: () => owner);
    final text = TextEditingController();
    final menu = AgentQuickMenu(api, text, skillCache: cache);
    text.value = const TextEditingValue(
      text: '/写',
      selection: TextSelection.collapsed(offset: 2),
    );
    await tester.pump(const Duration(milliseconds: 150));
    await tester.pump();
    expect(menu.items.single.title, '写作');
    text.value = const TextEditingValue(
      text: '/写作',
      selection: TextSelection.collapsed(offset: 3),
    );
    await tester.pump(const Duration(milliseconds: 150));
    await tester.pump();
    expect(api.calls, 1);
    owner = 'b';
    expect((await cache.list()).single['name'], '写作');
    expect(api.calls, 2);
    menu.dispose();
    text.dispose();
  });
  test('trigger respects selection, composition, emails and URLs', () {
    QuickTrigger? detect(String text, int caret) => detectAgentQuickTrigger(
      TextEditingValue(
        text: text,
        selection: TextSelection.collapsed(offset: caret),
      ),
    );
    expect(detect('前文 @页面 后文', 6)?.query, '页面');
    expect(detect('@Release Notes', 14)?.query, 'Release Notes');
    expect(detect('@Release\nNotes', 14), isNull);
    expect(detect('mail a@b', 8), isNull);
    expect(detect('https://host/a', 14), isNull);
    expect(detect('/工具', 3)?.mode, QuickMode.skill);
    expect(
      detectAgentQuickTrigger(
        const TextEditingValue(
          text: '@中',
          selection: TextSelection.collapsed(offset: 2),
          composing: TextRange(start: 1, end: 2),
        ),
      ),
      isNull,
    );
    expect(
      detectAgentQuickTrigger(
        const TextEditingValue(
          text: '@abc',
          selection: TextSelection(baseOffset: 1, extentOffset: 3),
        ),
      ),
      isNull,
    );
  });
  test('token removal preserves text and caret in the middle', () {
    final trigger = detectAgentQuickTrigger(
      const TextEditingValue(
        text: '前 @页面 后',
        selection: TextSelection.collapsed(offset: 5),
      ),
    )!;
    final value = removeAgentQuickToken(
      const TextEditingValue(
        text: '前 @页面 后',
        selection: TextSelection.collapsed(offset: 5),
      ),
      trigger,
    );
    expect(value.text, '前 后');
    expect(value.selection.baseOffset, 2);
  });
  test(
    'recent conversations use local calendar boundaries and sort newest',
    () {
      final groups = groupAgentConversations([
        {'id': 'old', 'updatedAt': '2026-11-11T12:00:00'},
        {'id': 'today', 'updatedAt': '2026-11-23T08:00:00'},
        {'id': 'yesterday', 'updatedAt': '2026-11-22T08:00:00'},
        {'id': 'week', 'updatedAt': '2026-11-20T08:00:00'},
      ], DateTime(2026, 11, 23, 12));
      expect(groups.map((g) => g.label), ['今天', '昨天', '过去 7 天', '更早']);
      expect(groups.map((g) => g.items.single['id']), [
        'today',
        'yesterday',
        'week',
        'old',
      ]);
    },
  );
}
