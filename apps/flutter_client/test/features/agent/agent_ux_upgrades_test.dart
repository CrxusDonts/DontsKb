import 'package:dio/dio.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_context_meter.dart';
import 'package:dontskb_client/features/agent/agent_execution_details.dart';
import 'package:dontskb_client/features/agent/agent_protocol.dart';
import 'package:dontskb_client/features/agent/agent_task_answer_footer.dart';
import 'package:dontskb_client/features/agent/agent_task_execution.dart';
import 'package:dontskb_client/features/agent/agent_thread_view.dart';
import 'package:dontskb_client/features/agent/agent_ui_kit.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

Widget _wrapApp(Widget child) => buildWorkspaceShadApp(
  themeMode: ThemeMode.light,
  appBuilder: (_) => MaterialApp(
    theme: workspaceTheme(Brightness.light),
    home: Scaffold(body: child),
  ),
);

Map<String, dynamic> _usage({
  required int usedTokens,
  int meterMaxTokens = 200000,
  int hardWindowTokens = 200000,
  int triggerTokens = 160000,
  String windowSource = 'configured',
  String estimationMode = 'exact',
  String? modelName = 'claude-sonnet-4',
  int historyTurns = 6,
  int historyOmitted = 0,
  bool canCompact = true,
  String? compactDisabledReason,
  Map<String, dynamic>? breakdown,
  Map<String, dynamic>? lastCompaction,
}) => {
  'usedTokens': usedTokens,
  'meterMaxTokens': meterMaxTokens,
  'hardWindowTokens': hardWindowTokens,
  'triggerTokens': triggerTokens,
  'reservedOutputTokens': 16384,
  'windowSource': windowSource,
  'estimationMode': estimationMode,
  'modelName': modelName,
  'historyTurns': historyTurns,
  'historyOmitted': historyOmitted,
  'compactableTurns': historyTurns,
  'canCompact': canCompact,
  'compactDisabledReason': compactDisabledReason,
  'breakdown':
      breakdown ??
      {
        'systemAndTools': 4200,
        'compactionSummary': 1800,
        'history': 32000,
        'workingSet': 6000,
        'currentTask': 4000,
      },
  'lastCompaction': lastCompaction,
};

Map<String, dynamic> _toolItem(
  String id,
  String name, {
  String kind = 'tool',
  String status = 'completed',
  String preview = '',
  int durationMillis = 120,
}) => {
  'id': id,
  'taskId': 'task-1',
  'revision': 1,
  'kind': kind,
  'name': name,
  'status': status,
  'preview': preview,
  'durationMillis': durationMillis,
  'startedAt': '2026-12-04T10:00:00Z',
};

class _TimelineTestApi extends ApiClient {
  _TimelineTestApi({required this.items, required this.details})
    : super(origin: Uri.parse('http://localhost'));

  final List<Map<String, dynamic>> items;
  final Map<String, Map<String, dynamic>> details;
  final List<String> requestedDetails = <String>[];

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/agent/tasks/task-1/execution-items') {
      return {'items': items, 'nextCursor': null};
    }
    final detailMatch = RegExp(
      r'^/api/v1/agent/tasks/task-1/execution-items/([^/]+)$',
    ).firstMatch(path);
    if (detailMatch != null) {
      requestedDetails.add(path);
      final id = Uri.decodeComponent(detailMatch.group(1)!);
      return details[id];
    }
    return const <String, dynamic>{};
  }
}

void main() {
  group('AgentContextMeter', () {
    test(
      'AgentSnapshot parses and preserves contextUsage across transforms',
      () {
        final raw = {
          'conversation': {'id': 'conv-1', 'title': '测试'},
          'sequence': 5,
          'tasks': const [],
          'messages': const [],
          'references': const [],
          'contextUsage': _usage(usedTokens: 48000),
        };
        final snap = AgentSnapshot.fromJson(raw);
        expect(snap.contextUsage?['usedTokens'], 48000);
        expect(
          snap.withConversation({
            'id': 'conv-1',
            'title': '新标题',
          }).contextUsage?['usedTokens'],
          48000,
        );
        final afterEvent = snap.apply(
          AgentEvent('conv-1', null, 6, 'approval_mode_changed', {
            'approvalMode': 'bypass',
          }),
        );
        expect(afterEvent.contextUsage?['usedTokens'], 48000);
        final afterCompaction = afterEvent.withCompaction({
          'id': 'cmp-1',
          'conversationId': 'conv-1',
          'messageId': 'msg-1',
          'summary': '摘要',
          'compactedTurns': 2,
        });
        expect(afterCompaction.contextUsage?['usedTokens'], 48000);
      },
    );

    testWidgets(
      'renders threshold ring colors, exact/estimated pills, breakdown, historyOmitted tip, server canCompact, and session footer',
      (tester) async {
        KbMotion.disableContinuousAnimations = true;
        addTearDown(() => KbMotion.disableContinuousAnimations = false);
        tester.view.devicePixelRatio = 1;
        tester.view.physicalSize = const Size(1280, 900);
        addTearDown(tester.view.resetDevicePixelRatio);
        addTearDown(tester.view.resetPhysicalSize);

        Future<void> pumpMeter(Map<String, dynamic> usage) async {
          final snapshot = AgentSnapshot(
            {'id': 'conv-1', 'title': '会话'},
            [
              {
                'id': 't-1',
                'status': 'completed',
                'modelRequests': 2,
                'toolCalls': 4,
                'activeMillis': 30000,
              },
              {
                'id': 't-2',
                'status': 'completed',
                'modelRequests': 3,
                'toolCalls': 8,
                'activeMillis': 45000,
              },
            ],
            1,
            contextUsage: usage,
          );
          await tester.pumpWidget(
            _wrapApp(
              Align(
                alignment: Alignment.topRight,
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: AgentContextMeter(
                    snapshot: snapshot,
                    onCompact: ({String? instruction}) async => {
                      'compactedTurns': 3,
                    },
                  ),
                ),
              ),
            ),
          );
          await tester.pumpAndSettle();
        }

        // 1. Normal (<70%): kb.fg ring color, exact mode, configured window, historyOmitted & lastCompaction.
        await pumpMeter(
          _usage(
            usedTokens: 48000,
            windowSource: 'configured',
            estimationMode: 'exact',
            historyTurns: 6,
            historyOmitted: 3,
            canCompact: false,
            compactDisabledReason: '服务端判定暂不可压缩',
            lastCompaction: {
              'compactedAt': '2026-12-04T10:00:00Z',
              'compactedTurns': 4,
              'sourceChars': 12000,
              'summaryChars': 800,
              'savedTokensEstimate': 18500,
            },
          ),
        );
        final kb = tester.element(find.byType(AgentContextMeter)).kb;
        var ring = tester.widget<CustomPaint>(
          find.byKey(const ValueKey('agent-context-meter-ring')),
        );
        expect(
          (ring.painter! as AgentContextMeterRingPainter).progressColor,
          kb.fg,
        );
        expect(find.text('24%'), findsOneWidget);

        await tester.tap(
          find.byKey(const ValueKey('agent-context-meter-button')),
        );
        await tester.pumpAndSettle();

        expect(find.text('上下文窗口'), findsOneWidget);
        expect(find.text('48k / 200k'), findsOneWidget);
        expect(find.text('实测'), findsOneWidget);
        expect(find.textContaining('已配窗口 · 约 160k 自动压缩'), findsOneWidget);
        expect(find.text('系统与工具'), findsOneWidget);
        expect(find.text('压缩摘要'), findsOneWidget);
        expect(find.text('对话历史 (6 轮)'), findsOneWidget);
        expect(find.text('工作集'), findsOneWidget);
        expect(find.text('当前任务'), findsOneWidget);
        expect(find.text('已有 3 轮较早对话超出原文窗口，建议压缩保留要点'), findsOneWidget);
        expect(find.text('上次压缩：涵盖 4 轮 · 释放约 18.5k tokens'), findsOneWidget);
        // Server-authoritative canCompact: false overrides local heuristic.
        expect(find.text('服务端判定暂不可压缩'), findsOneWidget);
        expect(
          find.byKey(const ValueKey('agent-compaction-confirm-button')),
          findsNothing,
        );
        expect(
          find.text('模型请求 5 次 · 工具调用 12 次 · 用时 1 分 15 秒 · 2 个任务'),
          findsOneWidget,
        );

        // Close popover before switching usage.
        await tester.tap(
          find.byKey(const ValueKey('agent-context-meter-button')),
        );
        await tester.pumpAndSettle();

        // 2. Warning (>70% and <=90%): kb.warning ring color, estimated pill.
        await pumpMeter(
          _usage(
            usedTokens: 160000,
            windowSource: 'inferred',
            estimationMode: 'estimated',
          ),
        );
        ring = tester.widget<CustomPaint>(
          find.byKey(const ValueKey('agent-context-meter-ring')),
        );
        expect(
          (ring.painter! as AgentContextMeterRingPainter).progressColor,
          kb.warning,
        );
        expect(find.text('80%'), findsOneWidget);

        await tester.tap(
          find.byKey(const ValueKey('agent-context-meter-button')),
        );
        await tester.pumpAndSettle();
        expect(find.text('估算'), findsOneWidget);
        expect(find.textContaining('约 160k 自动压缩'), findsOneWidget);
        await tester.tap(
          find.byKey(const ValueKey('agent-context-meter-button')),
        );
        await tester.pumpAndSettle();

        // 3. Danger (>90%): kb.danger ring color.
        await pumpMeter(_usage(usedTokens: 186000));
        ring = tester.widget<CustomPaint>(
          find.byKey(const ValueKey('agent-context-meter-ring')),
        );
        expect(
          (ring.painter! as AgentContextMeterRingPainter).progressColor,
          kb.danger,
        );
        expect(find.text('93%'), findsOneWidget);
      },
    );
  });

  group('Inline citation pills', () {
    test('numbers verified citations in order while skipping code fences', () {
      const markdown = '''
```md
[ignored](dontskb-material:mat-2)
```
参考 inline `[ignored](dontskb-material:mat-2)` 后，先看架构[1](dontskb-material:mat-2)，再看网页[2](dontskb-material:mat-1)。
''';
      final sources = <Map<String, dynamic>>[
        {
          'sourceTaskId': 'task-1',
          'material': {'id': 'mat-1', 'title': 'Flutter 文档'},
        },
        {
          'sourceTaskId': 'task-1',
          'material': {'id': 'mat-2', 'title': '后端架构设计'},
        },
      ];
      final numbers = buildAgentCitationNumbers(markdown, sources);
      expect(numbers, {'mat-2': 1, 'mat-1': 2});
    });

    testWidgets(
      'renders crisp inline citation pills with rich tooltip and opens material viewer on tap',
      (tester) async {
        KbMotion.disableContinuousAnimations = true;
        addTearDown(() => KbMotion.disableContinuousAnimations = false);

        Map<String, dynamic>? opened;
        final usedSources = <Map<String, dynamic>>[
          {
            'sourceTaskId': 'task-1',
            'material': {
              'id': 'mat-doc',
              'title': '后端架构设计',
              'documentId': 'doc-1',
              'revision': 3,
              'card': {'kind': 'document', 'summary': '约定 Java 模块化单体边界'},
            },
          },
          {
            'sourceTaskId': 'task-1',
            'material': {
              'id': 'mat-web',
              'title': 'Tavily 搜索 · Flutter Rendering Guide',
              'externalSource': {
                'url': 'https://docs.flutter.dev/ui/layout',
                'domain': 'docs.flutter.dev',
              },
              'card': {'kind': 'web_page', 'subtitle': 'docs.flutter.dev'},
            },
          },
        ];

        final snapshot = AgentSnapshot(
          {'id': 'conv-1', 'title': '引用测试'},
          [
            {
              'id': 'task-1',
              'conversationId': 'conv-1',
              'goal': '核对架构与渲染细节',
              'goalRevision': 1,
              'status': 'completed',
              'answer': '核心设计见[1](dontskb-material:mat-doc)与[2](dontskb-material:mat-web)，未知引用[3](dontskb-material:missing)。',
              'usedSources': usedSources,
              'createdAt': '2026-12-04T10:00:00Z',
            },
          ],
          1,
        );

        await tester.pumpWidget(
          _wrapApp(
            AgentThreadView(
              snapshot: snapshot,
              onShowMaterial: (source) => opened = source,
              runBuilder: (_, _, answer, _) =>
                  answer ?? const SizedBox.shrink(),
            ),
          ),
        );
        await tester.pumpAndSettle();

        final docChip = find.byKey(
          const ValueKey('agent-inline-citation-mat-doc'),
        );
        final webChip = find.byKey(
          const ValueKey('agent-inline-citation-mat-web'),
        );
        expect(docChip, findsOneWidget);
        expect(webChip, findsOneWidget);
        expect(
          find.descendant(of: docChip, matching: find.text('1')),
          findsOneWidget,
        );
        expect(
          find.descendant(of: webChip, matching: find.text('2')),
          findsOneWidget,
        );
        expect(find.text('3（来源未核实）'), findsOneWidget);

        // Verify tooltip content includes title + type/revision or type/domain.
        final docTooltip = tester.widget<Tooltip>(
          find.descendant(of: docChip, matching: find.byType(Tooltip)),
        );
        expect(docTooltip.message, contains('后端架构设计'));
        expect(docTooltip.message, contains('文档 · 修订 v3'));

        final webTooltip = tester.widget<Tooltip>(
          find.descendant(of: webChip, matching: find.byType(Tooltip)),
        );
        expect(webTooltip.message, contains('Flutter Rendering Guide'));
        expect(webTooltip.message, contains('网页 · docs.flutter.dev'));

        // Tapping opens rich citation preview popover; tapping "查看来源" opens material viewer.
        await tester.tap(webChip);
        await tester.pumpAndSettle();
        expect(find.text('Flutter Rendering Guide'), findsOneWidget);
        expect(find.text('查看来源'), findsOneWidget);
        await tester.tap(
          find.byKey(const ValueKey('agent-citation-open-source')),
        );
        await tester.pumpAndSettle();
        expect(opened?['sourceTaskId'], 'task-1');
        expect(agentMap(opened?['material'])['id'], 'mat-web');
      },
    );

    test('strips redundant trailing pure-link reference lists while preserving commented and reading lists with titles', () {
      final sources = <Map<String, dynamic>>[
        {
          'sourceTaskId': 'task-1',
          'material': {
            'id': 'mat-1',
            'title': 'Tavily 搜索 · Google DeepMind Blog',
            'externalSource': {
              'url': 'https://deepmind.google/gemini-4',
              'domain': 'deepmind.google',
            },
            'card': {'kind': 'web_page', 'subtitle': 'deepmind.google'},
          },
        },
        {
          'sourceTaskId': 'task-1',
          'material': {
            'id': 'mat-2',
            'title': 'Gemini API Docs',
            'externalSource': {
              'url': 'https://ai.google.dev/gemini-api',
              'domain': 'ai.google.dev',
            },
            'card': {'kind': 'web_page', 'subtitle': 'ai.google.dev'},
          },
        },
      ];

      const trailingPureRefs = '''
模型分为三档[来源](dontskb-material:mat-1)。

**参考依据:**

- [Google DeepMind Blog](dontskb-material:mat-1)
- [Gemini API Docs](dontskb-material:mat-2)
''';
      expect(
        normalizeAgentCitationMarkdown(trailingPureRefs, sources),
        '模型分为三档[来源](dontskb-material:mat-1)。',
      );

      const trailingCommentedRefs = '''
模型分为三档。

**参考依据：**

- [Google DeepMind 官方博客](dontskb-material:mat-1)：公布三档模型定位
- [1](dontskb-material:mat-2)：介绍 thinking_level 参数
''';
      expect(normalizeAgentCitationMarkdown(trailingCommentedRefs, sources), '''
模型分为三档。

**参考依据：**

- Google DeepMind 官方博客[Google DeepMind 官方博客](dontskb-material:mat-1)：公布三档模型定位
- Gemini API Docs[1](dontskb-material:mat-2)：介绍 thinking_level 参数
''');

      const readingList = '''
推荐先看以下两篇：
- [Google DeepMind Blog](dontskb-material:mat-1)
- [2](dontskb-material:mat-2)
''';
      expect(normalizeAgentCitationMarkdown(readingList, sources), '''
推荐先看以下两篇：
- Google DeepMind Blog[Google DeepMind Blog](dontskb-material:mat-1)
- Gemini API Docs[2](dontskb-material:mat-2)
''');

      // Standalone-only answer must never become empty; upgrade with titles instead.
      const onlyRefs = '''
**参考依据：**
- [1](dontskb-material:mat-1)
''';
      expect(normalizeAgentCitationMarkdown(onlyRefs, sources), '''
**参考依据：**
- Google DeepMind Blog[1](dontskb-material:mat-1)
''');
    });

    testWidgets(
      'hides redundant trailing reference bullets in AgentMarkdownView and orders AgentTaskAnswerFooter cleanly',
      (tester) async {
        KbMotion.disableContinuousAnimations = true;
        addTearDown(() => KbMotion.disableContinuousAnimations = false);

        final usedSources = <Map<String, dynamic>>[
          {
            'sourceTaskId': 'task-1',
            'material': {
              'id': 'mat-a',
              'title': 'Tavily 搜索 · Gemini 4 Pricing',
              'externalSource': {
                'url': 'https://ai.google.dev/pricing',
                'domain': 'ai.google.dev',
              },
              'card': {'kind': 'web_page', 'subtitle': 'ai.google.dev'},
            },
          },
          {
            'sourceTaskId': 'task-1',
            'material': {
              'id': 'mat-b',
              'title': 'Tavily 网页 · Google DeepMind Blog',
              'externalSource': {
                'url': 'https://deepmind.google/gemini',
                'domain': 'deepmind.google',
              },
              'card': {'kind': 'web_page', 'subtitle': 'deepmind.google'},
            },
          },
        ];

        const answer = '''
核心结论先参考官方发布[来源](dontskb-material:mat-b)。

**参考依据:**

- [Google DeepMind Blog](dontskb-material:mat-b)
- [Gemini 4 Pricing](dontskb-material:mat-a)
''';

        await tester.pumpWidget(
          _wrapApp(
            SingleChildScrollView(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  AgentMarkdownView(data: answer, usedSources: usedSources),
                  AgentTaskAnswerFooter(
                    usedSources: usedSources,
                    answerText: answer,
                    onShowMaterial: (_) {},
                  ),
                ],
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.textContaining('参考依据'), findsNothing);
        expect(find.text('本回答引用了 2 份来源'), findsOneWidget);

        await tester.tap(find.byKey(const ValueKey('agent-sources-toggle')));
        await tester.pumpAndSettle();

        // Ordered by first citation appearance (mat-b = 1, mat-a = 2) with vendor prefix stripped.
        expect(find.text('Google DeepMind Blog'), findsOneWidget);
        expect(find.text('Gemini 4 Pricing'), findsOneWidget);
        expect(find.textContaining('Tavily'), findsNothing);
        final firstY = tester.getTopLeft(find.text('Google DeepMind Blog')).dy;
        final secondY = tester.getTopLeft(find.text('Gemini 4 Pricing')).dy;
        expect(firstY, lessThan(secondY));
      },
    );
  });

  group('Execution timeline batching & vertical rail', () {
    test('groups consecutive completed read-only tools and never merges active/failed/write/compaction/message items', () {
      final items = <Map<String, dynamic>>[
        _toolItem('b-1', 'read_document_blocks', durationMillis: 100),
        _toolItem('b-2', 'read_document_blocks', durationMillis: 150),
        _toolItem('b-3', 'read_document_blocks', durationMillis: 250),
        for (var i = 1; i <= 9; i++)
          _toolItem('s-$i', 'read_block_source', durationMillis: 100),
        // Must NOT merge running / failed / write / compaction / message.
        _toolItem('r-1', 'read_block_source', status: 'running'),
        _toolItem('f-1', 'read_block_source', status: 'failed'),
        _toolItem('w-1', 'write_file'),
        _toolItem('w-2', 'write_file'),
        _toolItem('e-1', 'execute'),
        _toolItem('e-2', 'execute'),
        _toolItem('d-1', 'delegate_tasks'),
        _toolItem('d-2', 'delegate_tasks'),
        _toolItem('m-1', 'message', kind: 'message'),
        _toolItem('c-1', 'context_compaction', kind: 'compaction'),
        _toolItem('c-2', 'context_compaction', kind: 'compaction'),
        // Single read-only tool stays unbatched.
        _toolItem('k-1', 'search_knowledge'),
      ];

      final grouped = groupAgentExecutionItems(items);
      expect(grouped, hasLength(14));

      expect(grouped[0], isA<AgentExecutionBatchEntry>());
      final blocksBatch = grouped[0] as AgentExecutionBatchEntry;
      expect(blocksBatch.toolName, 'read_document_blocks');
      expect(blocksBatch.items, hasLength(3));
      expect(blocksBatch.totalDurationMillis, 500);

      expect(grouped[1], isA<AgentExecutionBatchEntry>());
      final sourceBatch = grouped[1] as AgentExecutionBatchEntry;
      expect(sourceBatch.toolName, 'read_block_source');
      expect(sourceBatch.items, hasLength(9));
      expect(sourceBatch.totalDurationMillis, 900);

      for (var idx = 2; idx < grouped.length; idx++) {
        expect(grouped[idx], isA<AgentExecutionSingleEntry>());
      }
    });

    testWidgets(
      'collapses 3x read_document_blocks + 9x read_block_source into 2 rail rows and expands item detail lazily with raw tool badge',
      (tester) async {
        KbMotion.disableContinuousAnimations = true;
        addTearDown(() => KbMotion.disableContinuousAnimations = false);

        final items = <Map<String, dynamic>>[
          for (var i = 1; i <= 3; i++)
            _toolItem(
              'blk-$i',
              'read_document_blocks',
              preview: '章节 $i',
              durationMillis: 100,
            ),
          for (var i = 1; i <= 9; i++)
            _toolItem(
              'src-$i',
              'read_block_source',
              preview: 'chart-$i.mmd',
              durationMillis: 100,
            ),
        ];
        final api = _TimelineTestApi(
          items: items,
          details: {
            'src-2': {
              'item': items[4],
              'input': '{"blockId":"chart-2"}',
              'output': '{"source":"graph TD; A-->B"}',
              'inputTruncated': false,
              'outputTruncated': false,
            },
          },
        );

        await tester.pumpWidget(
          _wrapApp(
            SingleChildScrollView(
              child: AgentTaskExecution(
                api: api,
                task: const {
                  'id': 'task-1',
                  'status': 'running',
                  'goalRevision': 1,
                  'toolCalls': 12,
                },
                historyVersion: 0,
                onOpenFile: (_) {},
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        // Collapsed into exactly 2 compact batch rail rows with Chinese labels.
        expect(find.text('读取文章结构 · 3 次'), findsOneWidget);
        expect(find.text('读取图表源码 · 9 次'), findsOneWidget);
        // Raw tool names are NOT shouted on collapsed rows.
        expect(find.text('read_document_blocks'), findsNothing);
        expect(find.text('read_block_source'), findsNothing);
        expect(api.requestedDetails, isEmpty);

        // Expand the 9x read_block_source batch row.
        await tester.tap(find.text('读取图表源码 · 9 次'));
        await tester.pumpAndSettle();
        expect(find.text('chart-2.mmd'), findsOneWidget);
        expect(api.requestedDetails, isEmpty);

        // Expand one nested item -> lazily loads detail and shows raw mono badge.
        await tester.tap(
          find.byKey(const ValueKey('agent-tool-trigger-src-2')),
        );
        await tester.pumpAndSettle();
        expect(api.requestedDetails, [
          '/api/v1/agent/tasks/task-1/execution-items/src-2',
        ]);
        expect(
          find.byKey(const ValueKey('agent-tool-raw-name-read_block_source')),
          findsOneWidget,
        );
        expect(find.text('read_block_source'), findsOneWidget);
        expect(find.textContaining('graph TD; A-->B'), findsOneWidget);
      },
    );
  });
}
