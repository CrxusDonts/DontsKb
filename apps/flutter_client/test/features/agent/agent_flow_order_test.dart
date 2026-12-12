import 'dart:async';

import 'package:dio/dio.dart';
// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/gestures.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_controller.dart';
import 'package:dontskb_client/features/agent/agent_thread_view.dart';
import 'package:dontskb_client/features/agent/agent_protocol.dart';
import 'package:dontskb_client/features/agent/agent_run_turn.dart';
import 'package:dontskb_client/features/agent/agent_user_input_card.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

class _FlowTestApi extends ApiClient {
  _FlowTestApi() : super(origin: Uri.parse('http://localhost'));

  final StreamController<List<int>> events =
      StreamController<List<int>>.broadcast();
  Map<String, dynamic>? userInputDetail;

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path.endsWith('/execution-items')) {
      return {'items': const <Object>[]};
    }
    if (path.contains('/proposals/') && userInputDetail != null) {
      return userInputDetail!;
    }
    return const <String, Object?>{};
  }

  @override
  Stream<List<int>> stream(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) => events.stream;
}

void main() {
  testWidgets(
    'stream growth anchors each rendered frame and preserves manual reading',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(720, 620));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final initialParagraphs = '长段落内容，供读者回滚阅读。\n\n' * 24;
      final output = ValueNotifier('初始段落。\n\n$initialParagraphs');
      addTearDown(output.dispose);
      const composerKey = ValueKey('fixed-composer');
      const footerKey = ValueKey('msg:answer');
      const goalKey = ValueKey('goal:active');
      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.light,
          appBuilder: (_) => MaterialApp(
            theme: workspaceTheme(Brightness.light),
            home: Scaffold(
              body: Column(
                children: [
                  Expanded(
                    child: ValueListenableBuilder<String>(
                      valueListenable: output,
                      builder: (context, text, child) => AgentThreadView(
                        snapshot: AgentSnapshot(
                          {'id': 'c'},
                          [
                            {
                              'id': 'active',
                              'status': 'running',
                              'goal': '前面的稳定锚点',
                              'goalRevision': 1,
                              'currentMessageId': 'answer',
                              'currentText': text,
                            },
                          ],
                          text.length,
                        ),
                        runBuilder: (_, _, answer, _) =>
                            answer ?? const SizedBox.shrink(),
                      ),
                    ),
                  ),
                  const SizedBox(key: composerKey, height: 110),
                ],
              ),
            ),
          ),
        ),
      );
      await tester.pump(const Duration(milliseconds: 1600));
      await tester.pump(const Duration(milliseconds: 16));
      await tester.pump(const Duration(milliseconds: 16));
      final footer = find.byKey(footerKey);
      final composer = find.byKey(composerKey);
      final composerTop = tester.getTopLeft(composer).dy;
      final footerBottom = tester.getBottomRight(footer).dy;
      final positions = <double>[];
      final growingParagraph = '不断增加的长段落会跨好几行。' * 9;
      for (var index = 0; index < 8; index++) {
        output.value += '\n## 段落 ${index + 1}\n\n$growingParagraph\n\n';
        await tester.pump(const Duration(milliseconds: 50));
        positions.add(tester.getBottomRight(footer).dy);
        expect(tester.getTopLeft(composer).dy, composerTop);
      }
      expect(
        positions,
        everyElement(closeTo(footerBottom, 1)),
        reason: '已绘制帧的尾项应保持相同位置，初始 $footerBottom，逐块取样 $positions',
      );

      final stream = find.byKey(const ValueKey('agent-message-stream'));
      final scrollable = find
          .descendant(of: stream, matching: find.byType(Scrollable))
          .first;
      final position = tester.state<ScrollableState>(scrollable).position;
      final latest = find.byKey(const ValueKey('agent-jump-to-latest'));
      Future<void> wheel(double dy) => tester.sendEventToBinding(
        PointerScrollEvent(
          position: tester.getCenter(stream),
          scrollDelta: Offset(0, dy),
          kind: PointerDeviceKind.mouse,
        ),
      );
      await wheel(-24);
      await tester.pump();
      expect(position.extentAfter, closeTo(24, 1));
      final lightlyScrolled = position.pixels;
      output.value += '\n## 轻滚后输出\n\n$growingParagraph\n\n';
      await tester.pump(const Duration(milliseconds: 50));
      expect(
        position.pixels,
        closeTo(lightlyScrolled, 1),
        reason:
            '向上滚 24px 后应保持阅读 offset=$lightlyScrolled，当前 offset=${position.pixels}',
      );
      await tester.pump();
      expect(latest, findsOneWidget);
      await tester.tap(latest);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      await tester.pump();
      expect(position.extentAfter, lessThanOrEqualTo(1));

      await wheel(-24);
      await tester.pump();
      expect(position.extentAfter, closeTo(24, 1));
      await wheel(32);
      await tester.pump();
      expect(position.extentAfter, lessThanOrEqualTo(1));
      output.value += '\n## 手动滚回底部\n\n$growingParagraph\n\n';
      await tester.pump(const Duration(milliseconds: 50));
      expect(position.extentAfter, lessThanOrEqualTo(1));
      expect(latest, findsNothing);

      await tester.drag(stream, const Offset(0, 4000));
      await tester.pump(const Duration(milliseconds: 500));
      await tester.pump(const Duration(milliseconds: 500));
      final goal = find.byKey(goalKey);
      final goalTop = tester.getTopLeft(goal).dy;
      final laterParagraph = '更多正文，不应把阅读位置拉回最新。' * 9;
      for (var index = 0; index < 4; index++) {
        output.value += '\n## 后续 ${index + 1}\n\n$laterParagraph\n\n';
        await tester.pump(const Duration(milliseconds: 50));
        expect(tester.getTopLeft(goal).dy, closeTo(goalTop, 1));
        expect(tester.getTopLeft(composer).dy, composerTop);
      }
      expect(
        find.byKey(const ValueKey('agent-jump-to-latest')),
        findsOneWidget,
      );
    },
  );

  setUp(() => KbMotion.disableContinuousAnimations = true);
  tearDown(() => KbMotion.disableContinuousAnimations = false);

  testWidgets(
    'causal turn order renders goal -> execution -> process note -> final answer -> artifacts -> actions & sources, with hover copy and zero transient label jump',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1000, 900));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final copied = <String>[];
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        SystemChannels.platform,
        (call) async {
          if (call.method == 'Clipboard.setData') {
            copied.add('${(call.arguments as Map)['text']}');
          }
          return null;
        },
      );
      addTearDown(
        () => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
          SystemChannels.platform,
          null,
        ),
      );

      final api = _FlowTestApi();
      final controller = AgentController(api);
      addTearDown(controller.dispose);

      final snapshot = AgentSnapshot.fromJson({
        'conversation': {'id': 'c1', 'title': '因果顺序验证'},
        'sequence': 1,
        'messages': [
          {
            'id': 'u-sending',
            'role': 'user',
            'kind': 'user_input',
            'content': '发送中不跳动消息',
            '_localPending': true,
            'createdAt': '2026-11-26T09:00:00Z',
          },
          {
            'id': 'u-waiting',
            'role': 'user',
            'kind': 'user_input',
            'content': '本地等待发送消息',
            '_localPending': true,
            '_localQueued': true,
            'createdAt': '2026-11-26T09:00:02Z',
          },
        ],
        'tasks': [
          {
            'id': 't1',
            'goal': '请梳理架构并输出图表',
            'goalRevision': 1,
            'status': 'completed',
            'answer': '已完成梳理，核心结论如下。',
            'toolCalls': 2,
            'activeMillis': 3200,
            'createdAt': '2026-11-26T09:01:00Z',
            'liveExecutionItems': [
              {
                'id': 'step-1',
                'taskId': 't1',
                'kind': 'tool',
                'name': 'read_file',
                'status': 'completed',
                'preview': '读取 · /workspace/notes/arch.md',
                'startedAt': '2026-11-26T09:01:01Z',
              },
            ],
            'closedMessages': [
              {'id': 'note-1', 'text': '先查看架构文档并生成产物。'},
              {'id': 'final-1', 'text': '已完成梳理，核心结论如下。'},
            ],
            'workspaceOutputs': [
              {
                'id': 'out-1',
                'fileName': 'arch.svg',
                'relativePath': 'outputs/arch.svg',
                'role': 'output',
                'sourceKind': 'explicit',
                'contentType': 'image/svg+xml',
                'size': 2048,
              },
            ],
            'materials': [
              {'id': 'candidate', 'title': '未使用材料'},
            ],
            'usedSources': [
              {
                'sourceTaskId': 't',
                'material': {'id': 'mat-1', 'title': '架构参考文档'},
              },
            ],
          },
        ],
      });

      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.light,
          appBuilder: (_) => MaterialApp(
            theme: workspaceTheme(Brightness.light),
            home: Scaffold(
              body: AgentThreadView(
                snapshot: snapshot,
                runBuilder: (context, task, answer, menu) => AgentRunView(
                  answer: answer,
                  api: api,
                  controller: controller,
                  task: task,
                  canEditQueuedGoal: false,
                  canChooseSendMode: false,
                  standaloneMode: true,
                  workflowProgress: null,
                  workflowRecovery: const <Widget>[],
                  completedAnswerActions: const Text('复制回答'),
                  onOpenWorkspace: () {},
                  onOpenWorkspaceFile: (_) {},
                  onOpenWorkspaceOutput: (_) {},
                  onLoadHistory: () {},
                  onEditQueuedGoal: () {},
                  onCancelTask: () {},
                  onResumeTask: () {},
                  onShowProposal: (_) {},
                  onShowMaterial: (_) {},
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Transient '正在发送', '正在处理' and plain '等待发送' text labels are removed;
      // local queued state uses a compact clock icon tooltip instead.
      expect(find.text('正在发送'), findsNothing);
      expect(find.text('正在处理'), findsNothing);
      expect(find.text('等待发送'), findsNothing);
      expect(find.byTooltip('等待发送'), findsOneWidget);

      // Verify strict causal top-to-bottom vertical order.
      final goalY = tester.getTopLeft(find.text('请梳理架构并输出图表')).dy;
      final processNoteY = tester
          .getTopLeft(find.textContaining('先查看架构文档并生成产物', findRichText: true))
          .dy;
      final execToggleY = tester
          .getTopLeft(find.byKey(const ValueKey('agent-execution-toggle')))
          .dy;
      final artifactY = tester
          .getTopLeft(find.byKey(const ValueKey('agent-artifact-card-out-1')))
          .dy;
      final finalAnswerY = tester
          .getTopLeft(find.textContaining('已完成梳理，核心结论如下', findRichText: true))
          .dy;
      final footerActionsY = tester.getTopLeft(find.text('复制回答')).dy;
      final sourcesToggleY = tester
          .getTopLeft(find.byKey(const ValueKey('agent-sources-toggle')))
          .dy;

      expect(goalY, lessThan(processNoteY));
      expect(execToggleY, lessThan(processNoteY));
      expect(execToggleY, lessThan(artifactY));
      expect(finalAnswerY, lessThan(artifactY));
      expect(finalAnswerY, lessThan(footerActionsY));
      expect(finalAnswerY, lessThan(sourcesToggleY));
      expect(footerActionsY, lessThan(sourcesToggleY));

      // Hover confirmed goal bubble to reveal Copy button and copy goal text.
      final gesture = await tester.createGesture(kind: PointerDeviceKind.mouse);
      await gesture.addPointer(
        location: tester.getCenter(find.text('请梳理架构并输出图表')),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('复制内容').last);
      await tester.pump();
      expect(copied, contains('请梳理架构并输出图表'));

      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
    },
  );

  testWidgets('parent card shows delegated goals and refreshes their results', (
    tester,
  ) async {
    final api = _FlowTestApi();
    final controller = AgentController(api);
    addTearDown(controller.dispose);
    final parent = {
      'id': 'parent',
      'goal': '整理调查',
      'goalRevision': 1,
      'status': 'completed',
    };
    await tester.pumpWidget(_buildCard(api, controller, parent));
    expect(find.byKey(const ValueKey('agent-delegated-toggle')), findsNothing);

    final children = [
      {'id': 'one', 'goal': '核对韩文来源', 'status': 'running'},
      {
        'id': 'two',
        'goal': '汇总四月数据',
        'status': 'succeeded',
        'summary': '共核对三份报表。',
      },
      {'id': 'three', 'goal': '读取旧记录', 'status': 'failed'},
      {'id': 'four', 'goal': '分析备用来源', 'status': 'cancelled'},
    ];
    await tester.pumpWidget(
      _buildCard(api, controller, {...parent, 'delegatedTasks': children}),
    );
    expect(find.textContaining('子智能体 · 1/4 已完成'), findsOneWidget);
    expect(find.textContaining('1 失败'), findsOneWidget);
    for (final (id, goal) in [
      ('one', '核对韩文来源'),
      ('two', '汇总四月数据'),
      ('three', '读取旧记录'),
      ('four', '分析备用来源'),
    ]) {
      final row = find.byKey(ValueKey(id));
      expect(
        find.descendant(of: row, matching: find.text(goal)),
        findsOneWidget,
      );
    }
    expect(
      find.descendant(
        of: find.byKey(const ValueKey('one')),
        matching: find.text('正在执行…'),
      ),
      findsOneWidget,
    );
    expect(
      find.descendant(
        of: find.byKey(const ValueKey('two')),
        matching: find.byIcon(LucideIcons.check),
      ),
      findsOneWidget,
    );
    // Succeeded rows are intentionally single-line without raw summary text.
    expect(find.text('共核对三份报表。'), findsNothing);
    expect(
      find.descendant(
        of: find.byKey(const ValueKey('three')),
        matching: find.text('子任务未能完成'),
      ),
      findsOneWidget,
    );
    expect(
      find.descendant(
        of: find.byKey(const ValueKey('four')),
        matching: find.text('已手动停止'),
      ),
      findsOneWidget,
    );

    await tester.pumpWidget(
      _buildCard(api, controller, {
        ...parent,
        'delegatedTasks': [
          {...children.first, 'status': 'succeeded', 'summary': '已确认原始出处。'},
          ...children.skip(1),
        ],
      }),
    );
    expect(find.text('已确认原始出处。'), findsNothing);
    expect(find.text('正在执行…'), findsNothing);
    expect(find.textContaining('4 个子智能体 · 2 已完成'), findsOneWidget);
    expect(find.byIcon(LucideIcons.check), findsNWidgets(2));
    await tester.pumpWidget(
      _buildCard(api, controller, {...parent, 'delegatedTasks': []}),
    );
    expect(find.byKey(const ValueKey('agent-delegated-toggle')), findsNothing);
    await api.events.close();
  });

  testWidgets(
    'running AgentRunView with trace omits duplicate status bar and stop button while keeping queued & resume controls',
    (tester) async {
      final api = _FlowTestApi();
      final controller = AgentController(api);
      addTearDown(controller.dispose);

      Widget buildCard(Map<String, dynamic> task, {bool canEdit = false}) =>
          _buildCard(api, controller, task, canEdit: canEdit);

      // 1. Running with trace: zero duplicate Stop button or top running row.
      await tester.pumpWidget(
        buildCard({
          'id': 't-run',
          'goal': '执行中',
          'goalRevision': 1,
          'status': 'running',
          'toolCalls': 1,
          'liveExecutionItems': [
            {
              'id': 'exec-1',
              'taskId': 't-run',
              'kind': 'tool',
              'name': 'execute',
              'status': 'running',
              'preview': r'$ ls',
            },
          ],
        }),
      );
      await tester.pump();
      expect(
        find.byKey(const ValueKey('agent-execution-toggle')),
        findsOneWidget,
      );
      expect(find.text('停止'), findsNothing);
      expect(find.text('正在处理…'), findsNothing);

      // 1b. Running without trace: renders an accessible waiting indicator without visible text.
      await tester.pumpWidget(
        buildCard({
          'id': 't-pretrace',
          'goal': '预备运行',
          'goalRevision': 1,
          'status': 'running',
        }),
      );
      await tester.pump();
      expect(find.bySemanticsLabel('Agent 正在响应'), findsOneWidget);
      expect(find.text('正在处理…'), findsNothing);

      // 2. Queued keeps 编辑 and 撤销.
      await tester.pumpWidget(
        buildCard({
          'id': 't-q',
          'goal': '排队任务',
          'goalRevision': 1,
          'status': 'queued',
        }, canEdit: true),
      );
      await tester.pump();
      expect(find.text('排队中'), findsOneWidget);
      expect(find.text('编辑'), findsOneWidget);
      expect(find.text('撤销'), findsOneWidget);

      const stopped = {
        'id': 't-c',
        'goal': '已停止任务',
        'goalRevision': 1,
        'status': 'cancelled',
      };
      await tester.pumpWidget(buildCard(stopped));
      await tester.pump();
      expect(find.text('已停止 · 尚未生成回答'), findsOneWidget);
      expect(find.text('继续'), findsNothing);

      const unfinished = [
        {
          'deliveryId': 'answer',
          'label': '回答用户问题',
          'required': true,
          'status': 'incomplete',
          'reason': 'model_output_incomplete',
        },
      ];
      await tester.pumpWidget(
        buildCard({...stopped, 'deliveries': unfinished}),
      );
      await tester.pump();
      expect(find.textContaining('回答用户问题（未完成）'), findsOneWidget);
      expect(find.text('继续'), findsNothing);

      await tester.pumpWidget(
        buildCard({
          ...stopped,
          'status': 'blocked',
          'blocker': 'execution_stopped',
          'canResume': true,
          'deliveries': unfinished,
        }),
      );
      await tester.pump();
      expect(find.textContaining('回答用户问题（未完成）'), findsOneWidget);
      expect(find.text('继续'), findsOneWidget);

      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
    },
  );

  testWidgets(
    'AgentUserInputCard renders single-layer compact options, expands custom input on focus, supports empty-options direct input, and clears bottom scroll padding',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(900, 700));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final api = _FlowTestApi();
      final controller = AgentController(api);
      addTearDown(controller.dispose);

      final detail = <String, dynamic>{
        'proposal': {
          'id': 'ask-1',
          'taskId': 't-ask',
          'kind': 'user_input',
          'status': 'pending',
          'summary': '请确认输出方式',
          'digest': 'd1',
        },
        'userInput': {
          'title': '请确认输出方式',
          'questions': [
            {
              'id': 'q1',
              'prompt': '选择格式',
              'selectionMode': 'single',
              'required': true,
              'allowCustomInput': true,
              'options': [
                {'id': 'o1', 'label': 'Markdown 报告', 'recommended': true},
                {'id': 'o2', 'label': 'PPT 大纲'},
              ],
            },
            {
              'id': 'q2',
              'prompt': '补充目标读者',
              'selectionMode': 'single',
              'required': false,
              'allowCustomInput': true,
              'options': const [],
            },
          ],
        },
      };

      final snapshot = AgentSnapshot.fromJson({
        'conversation': {'id': 'c-ask', 'title': 'ASK 会话'},
        'sequence': 1,
        'tasks': [
          for (var i = 0; i < 4; i++)
            {
              'id': 't-pad-$i',
              'goal': '前置问题 $i',
              'goalRevision': 1,
              'status': 'completed',
              'answer': '前置回答内容 $i，用来确保列表可滚动到底部并验证底部留白。',
              'createdAt': '2026-11-26T09:0$i:00Z',
            },
          {
            'id': 't-ask',
            'goal': '生成项目汇报',
            'goalRevision': 1,
            'status': 'waiting_confirmation',
            'createdAt': '2026-11-26T09:10:00Z',
            'proposals': [detail['proposal']],
          },
        ],
      });

      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.light,
          appBuilder: (_) => MaterialApp(
            theme: workspaceTheme(Brightness.light),
            home: Scaffold(
              body: AgentThreadView(
                snapshot: snapshot,
                runBuilder: (context, task, answer, menu) {
                  if (task['id'] == 't-ask') {
                    return AgentUserInputCard(
                      controller: controller,
                      proposal: detail['proposal'] as Map<String, dynamic>,
                      initialDetail: detail,
                    );
                  }
                  return answer ?? const SizedBox.shrink();
                },
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Default single-question step mode + keycap hints + toggle-all key.
      expect(find.text('第 1 / 2 题'), findsOneWidget);
      expect(
        find.byKey(const ValueKey('agent-ask-toggle-all')),
        findsOneWidget,
      );
      expect(find.text('1'), findsOneWidget);
      expect(find.text('2'), findsOneWidget);

      // Collapsed single-line custom input (maxLines == 1) expands on tap/focus.
      final q1FieldBefore = tester.widget<TextField>(
        find.byKey(const ValueKey('q1')),
      );
      expect(q1FieldBefore.maxLines, 1);

      await tester.tap(find.byKey(const ValueKey('q1')));
      await tester.pumpAndSettle();
      final q1FieldAfter = tester.widget<TextField>(
        find.byKey(const ValueKey('q1')),
      );
      expect(q1FieldAfter.maxLines, 3);

      // When scrolled to bottom, JumpToLatestPill is hidden and footer CTA is clearly visible inside viewport.
      expect(find.byKey(const ValueKey('agent-jump-to-latest')), findsNothing);
      final nextBtn = find.text('下一题 →');
      expect(nextBtn, findsOneWidget);
      expect(tester.getBottomRight(nextBtn).dy, lessThan(700 - 40));

      // Step 2 has options.isEmpty -> shows direct multiline input directly.
      await tester.tap(nextBtn);
      await tester.pumpAndSettle();
      expect(find.text('第 2 / 2 题'), findsOneWidget);
      final q2Field = tester.widget<TextField>(
        find.byKey(const ValueKey('q2')),
      );
      expect(q2Field.minLines, 2);
      expect(q2Field.maxLines, 3);
      expect(find.text('提交回复并继续'), findsOneWidget);
      expect(find.text('跳过，由助手决定'), findsOneWidget);
      expect(find.text('取消任务'), findsOneWidget);

      // Applied status renders calm compact Q&A summary row without interactive footer.
      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.light,
          appBuilder: (_) => MaterialApp(
            theme: workspaceTheme(Brightness.light),
            home: Scaffold(
              body: AgentUserInputCard(
                controller: controller,
                proposal: {
                  'id': 'ask-applied',
                  'taskId': 't-ask',
                  'kind': 'user_input',
                  'status': 'applied',
                  'summary': '已确认输出方式',
                  'digest': 'd2',
                },
                initialDetail: {
                  'proposal': {
                    'id': 'ask-applied',
                    'taskId': 't-ask',
                    'kind': 'user_input',
                    'status': 'applied',
                    'summary': '已确认输出方式',
                    'digest': 'd2',
                  },
                  'userInput': {
                    'title': '请确认输出方式',
                    'questions': [
                      {
                        'id': 'q1',
                        'prompt': '选择格式',
                        'options': [
                          {'id': 'o1', 'label': 'Markdown 报告'},
                        ],
                      },
                    ],
                    'response': {
                      'skipped': false,
                      'answers': [
                        {
                          'questionId': 'q1',
                          'selectedOptionIds': ['o1'],
                        },
                      ],
                    },
                  },
                },
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('已回复'), findsOneWidget);
      expect(find.text('选择格式'), findsOneWidget);
      expect(find.text('Markdown 报告'), findsOneWidget);
      expect(find.text('提交回复并继续'), findsNothing);

      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
    },
  );
}

Widget _buildCard(
  _FlowTestApi api,
  AgentController controller,
  Map<String, dynamic> task, {
  bool canEdit = false,
}) => MaterialApp(
  theme: workspaceTheme(Brightness.light),
  home: Scaffold(
    body: SingleChildScrollView(
      child: AgentRunView(
        api: api,
        controller: controller,
        task: task,
        canEditQueuedGoal: canEdit,
        canChooseSendMode: true,
        standaloneMode: true,
        workflowProgress: null,
        workflowRecovery: const <Widget>[],
        completedAnswerActions: null,
        onOpenWorkspace: () {},
        onOpenWorkspaceFile: (_) {},
        onOpenWorkspaceOutput: (_) {},
        onLoadHistory: () {},
        onEditQueuedGoal: () {},
        onCancelTask: () {},
        onResumeTask: () {},
        onShowProposal: (_) {},
        onShowMaterial: (_) {},
      ),
    ),
  ),
);
