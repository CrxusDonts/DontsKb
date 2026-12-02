import 'dart:convert';
import 'dart:io';

import 'package:dontskb_client/app/responsive_layout.dart';
import 'package:dontskb_client/app/dontskb_app.dart';
import 'package:dontskb_client/app/workspace_shell.dart';
import 'package:dontskb_client/data/asset_service.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/features/agent/agent_composer_card.dart';
import 'package:dontskb_client/features/agent/agent_controller.dart';
import 'package:dontskb_client/features/agent/agent_thread_view.dart';
import 'package:dontskb_client/features/agent/agent_protocol.dart';
import 'package:dontskb_client/features/agent/agent_proposal_review.dart';
import 'package:dontskb_client/features/agent/agent_screen.dart';
import 'package:dontskb_client/features/agent/agent_task_execution.dart';
import 'package:dontskb_client/features/agent/agent_ui_kit.dart';
import 'package:dontskb_client/features/agent/agent_workflow.dart';
import 'package:dontskb_client/features/captures/capture_repository.dart';
import 'package:dontskb_client/features/settings/settings_screen.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:uuid/uuid.dart';

import 'support/memory_session_store.dart';

const _agentPath = '/api/v1/agent';
const _optionsTitle = '选择材料范围';
const _uuid = Uuid();

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  const configPath = String.fromEnvironment('DONTS_TEST_CONFIG');
  const workspaceOutputOnly = bool.fromEnvironment(
    'DONTS_TEST_WORKSPACE_OUTPUT_ONLY',
  );
  FlutterSecureStorage.setMockInitialValues({});
  testWidgets(
    workspaceOutputOnly
        ? 'writes selected workspace outputs to articles after approval on macOS'
        : 'manages Agent confirmation, memory and workspace outputs on macOS',
    (tester) async {
      late final SessionController session;
      await tester.runAsync(() async {
        final config = agentMap(
          jsonDecode(await File(configPath).readAsString()),
        );
        final origin = Uri.parse(config['origin'] as String);
        expect(origin.scheme, 'http');
        expect(origin.host, '127.0.0.1');
        session = SessionController(
          origin: origin,
          store: MemorySessionStore(),
        );
        await session.signIn(
          config['username'] as String,
          config['password'] as String,
        );
        expect(session.account, isNotNull, reason: session.error);
        final provider = agentMap(
          await session.api.post(
            '$_agentPath/model-providers',
            data: {
              'operationId': _uuid.v4(),
              'baseRevision': 0,
              'name': '隔离模型服务',
              'baseUrl': config['modelOrigin'],
              'apiKey': 'synthetic-contract-only',
              'apiStyle': 'responses',
              'useProxy': false,
            },
          ),
        );
        final profile = agentMap(
          await session.api.post(
            '$_agentPath/model-profiles',
            data: {
              'operationId': _uuid.v4(),
              'baseRevision': 0,
              'name': '隔离确认模型',
              'providerId': provider['id'],
              'modelName': 'contract-only',
              'enabled': true,
            },
          ),
        );
        final catalog = agentMap(
          await session.api.get('$_agentPath/model-profiles'),
        );
        await session.api.put(
          '$_agentPath/model-profiles/default',
          data: {
            'operationId': _uuid.v4(),
            'catalogRevision': catalog['revision'],
            'selection': {
              'source': 'personal',
              'profileId': profile['id'],
              'expectedModelVersion': profile['configurationVersionId'],
              'expectedRevision': profile['revision'],
              'catalogRevision': catalog['revision'],
            },
          },
        );
      });

      await tester.pumpWidget(DontsKbApp(session: session));
      final agent = find.byType(AgentScreen);
      final composer = find.descendant(
        of: agent,
        matching: find.byWidgetPredicate(
          (widget) =>
              widget is TextField &&
              (widget.decoration?.hintText?.startsWith('向 Agent 提问') ?? false),
        ),
      );
      if (workspaceOutputOnly) {
        await _exerciseWorkspaceOutput(tester, session, composer);
        await tester.pumpWidget(const SizedBox.shrink());
        return;
      }
      await _tap(
        tester,
        find.byKey(
          ValueKey(Platform.isAndroid ? 'mobile-nav-agent' : 'nav-agent'),
        ),
      );
      for (final (scenario, action, message) in [
        ('回答', '提交回复并继续', '已按用户选择继续。'),
        ('跳过', '跳过，由助手决定', '已按默认范围继续。'),
        ('取消', '取消任务', null),
      ]) {
        if (find.text('Agent 首页').evaluate().isEmpty) {
          await _tap(tester, find.byTooltip('新对话'));
        }
        await _wait(
          tester,
          () => composer.evaluate().isNotEmpty,
          '$scenario：新会话的输入框',
        );
        final goal = '原生确认验收：$scenario';
        await _tap(tester, composer);
        await tester.enterText(composer, goal);
        await _tap(tester, find.byTooltip('发送'));
        await _wait(
          tester,
          () => find.text('推荐').evaluate().isNotEmpty,
          '$scenario：$_optionsTitle',
        );
        late String id;
        late String title;
        await tester.runAsync(() async {
          final conversations = agentList(
            await session.api.get('$_agentPath/conversations'),
          );
          final conversation = conversations.first;
          id = conversation['id'] as String;
          title = conversation['title'] as String;
          final task = await _readTask(session, id, goal);
          expect(task['status'], 'waiting_confirmation');
          final proposal = agentList(task['proposals']).single;
          expect(proposal['kind'], 'user_input');
          expect(proposal['status'], 'pending');
        });

        if (scenario == '回答') {
          await _tap(tester, find.text('近期材料'));
          final supplement = find.byKey(const ValueKey('scope'));
          await tester.ensureVisible(supplement);
          await tester.enterText(supplement, '限制在上周');
        }
        final trace = find.byType(AgentTaskExecution);
        if (scenario == '取消') {
          await _tap(
            tester,
            find.descendant(
              of: trace,
              matching: find.byKey(const ValueKey('agent-execution-toggle')),
            ),
          );
          await _tap(tester, find.text('查看完整记录'));
          final waiting = find.text('待确认');
          await _wait(tester, () => waiting.evaluate().isNotEmpty, '执行轨迹显示待确认');
          await _tap(tester, find.text('思考过程'));
          await _wait(
            tester,
            () => find.text('合成内部思考，不应混入回答或工具参数。').evaluate().isNotEmpty,
            '在执行轨迹查看服务端思考摘要',
          );
          await _tap(tester, find.byTooltip('关闭执行记录'));
        }
        await _tap(tester, find.text(action));

        if (message == null) {
          await _wait(
            tester,
            () => find.text('已取消任务').evaluate().isNotEmpty,
            '已取消任务',
          );
        } else {
          await _wait(
            tester,
            () =>
                find
                    .textContaining(message, findRichText: true)
                    .evaluate()
                    .isNotEmpty &&
                find.byTooltip('复制回答').evaluate().isNotEmpty,
            '$scenario：收到回复并完成',
          );
        }
        if (scenario == '取消') {
          await _tap(tester, find.text('查看完整记录'));
          final rejected = find.text('已拒绝');
          await _wait(
            tester,
            () => rejected.evaluate().isNotEmpty,
            '执行轨迹跟随取消更新为已拒绝',
          );
          await _tap(tester, find.byTooltip('关闭执行记录'));
        }
        await tester.runAsync(() async {
          final task = await _readTask(session, id, goal);
          final proposal = agentList(task['proposals']).single;
          if (message == null) {
            expect(task['status'], 'blocked');
            expect(task['blocker'], 'proposal_rejected');
            expect(proposal['status'], 'rejected');
            return;
          }
          expect(task['status'], 'completed');
          expect(task['answer'], message);
          expect(agentMap(proposal['receipt'])['action'], 'user_input');
          final detail = agentMap(
            await session.api.get('$_agentPath/proposals/${proposal['id']}'),
          );
          final response = agentMap(agentMap(detail['userInput'])['response']);
          expect(response['skipped'], scenario == '跳过');
        });
        expect(find.text('提交回复并继续'), findsNothing);

        if (scenario == '回答') {
          await _openKnowledgeBase(tester);
          await _wait(tester, () => agent.evaluate().isEmpty, '离开 Agent');
          await _tap(
            tester,
            find.byKey(
              ValueKey(Platform.isAndroid ? 'mobile-nav-agent' : 'nav-agent'),
            ),
          );
          final history = find.descendant(
            of: agent,
            matching: find.widgetWithText(ListTile, title),
          );
          await _tap(tester, history);
          await _wait(
            tester,
            () => find.text('近期材料 · 限制在上周').evaluate().isNotEmpty,
            '重开会话时读回确认答复',
          );
          expect(find.text('提交回复并继续'), findsNothing);
          await _exerciseMemorySettings(tester, session, id, composer);
          await tester.runAsync(() async {
            final task = await _readTask(session, id, goal);
            expect(task['answer'], message);
          });
        }
        if (scenario != '取消') {
          await _openKnowledgeBase(tester);
          await _wait(tester, () => agent.evaluate().isEmpty, '离开上一条会话');
          await _tap(
            tester,
            find.byKey(
              ValueKey(Platform.isAndroid ? 'mobile-nav-agent' : 'nav-agent'),
            ),
          );
          await _wait(
            tester,
            () => find.text('Agent 首页').evaluate().isNotEmpty,
            '全局 Agent 回到首页',
          );
        }
      }
      await _openKnowledgeBase(tester);
      await _wait(tester, () => agent.evaluate().isEmpty, '离开上一条会话');
      await _tap(
        tester,
        find.byKey(
          ValueKey(Platform.isAndroid ? 'mobile-nav-agent' : 'nav-agent'),
        ),
      );
      await _exerciseWorkspaceOutput(tester, session, composer);
      await _exerciseWorkspaceReview(tester, session);
      await tester.pumpWidget(const SizedBox.shrink());
    },
  );
}

Future<void> _exerciseWorkspaceReview(
  WidgetTester tester,
  SessionController session,
) async {
  const goal = '原生验收：工作台内审阅文章提案';
  late String proposalId, summary, conversationTitle;
  await tester.runAsync(() async {
    final capture = await CaptureRepository(
      request: (_, path, {data, query}) =>
          session.api.post(path, data: data, query: query),
    ).create(rawText: '隔离卡片原文');
    final controller = AgentController(session.api);
    try {
      await controller.create();
      final conversationId = controller.id!;
      expect(
        await controller.submit(
          goal,
          workflow: OrganizeCapture(
            capture['id'] as String,
            capture['revision'] as int,
            providedText: '补充后的隔离卡片原文',
          ),
        ),
        isTrue,
        reason: controller.error,
      );
      final deadline = DateTime.now().add(const Duration(seconds: 30));
      Map<String, dynamic>? proposal;
      while (DateTime.now().isBefore(deadline)) {
        final task = controller.snapshot?.tasks.firstOrNull;
        proposal = agentList(task?['proposals'])
            .where(
              (item) =>
                  item['kind'] == 'document_create' &&
                  item['status'] == 'pending',
            )
            .firstOrNull;
        if (proposal != null) break;
        await Future<void>.delayed(const Duration(milliseconds: 100));
      }
      expect(proposal, isNotNull, reason: controller.error);
      proposalId = proposal!['id'] as String;
      summary = proposal['summary'] as String;
      final conversations = agentList(
        await session.api.get('$_agentPath/conversations'),
      );
      conversationTitle =
          conversations.singleWhere(
                (item) => item['id'] == conversationId,
              )['title']
              as String;
    } finally {
      controller.dispose();
    }
  });

  final agent = find.byType(AgentScreen);
  await _openKnowledgeBase(tester);
  await _wait(tester, () => agent.evaluate().isEmpty, '离开旧会话');
  await _tap(
    tester,
    find.byKey(ValueKey(Platform.isAndroid ? 'mobile-nav-agent' : 'nav-agent')),
  );
  await _tap(
    tester,
    find.descendant(
      of: find.byType(ListTile),
      matching: find.text(conversationTitle),
    ),
  );
  final pane = find.byKey(const ValueKey('agent-workspace-pane'));
  await _wait(
    tester,
    () =>
        pane.evaluate().isNotEmpty || find.text(summary).evaluate().isNotEmpty,
    '加载待审阅文章提案',
  );
  if (pane.evaluate().isEmpty) {
    await _tap(tester, find.text(summary));
  }

  final review = find.byType(AgentProposalReview);
  final create = find.descendant(
    of: review,
    matching: find.widgetWithText(ShadButton, '确认写入文章'),
  );
  await _wait(tester, () {
    final button = create.evaluate().singleOrNull?.widget;
    return button is ShadButton && button.onPressed != null;
  }, '候选正文加载后可确认');
  expect(
    find.ancestor(of: review, matching: find.byType(AlertDialog)),
    findsNothing,
  );
  await _tap(tester, create);
  await _wait(
    tester,
    () =>
        find
            .descendant(of: review, matching: find.text('已应用'))
            .evaluate()
            .isNotEmpty &&
        find
            .descendant(
              of: review,
              matching: find.textContaining('回执：document_create'),
            )
            .evaluate()
            .isNotEmpty,
    '同一面板显示创建回执',
  );
  await tester.runAsync(() async {
    final detail = agentMap(
      await session.api.get('$_agentPath/proposals/$proposalId'),
    );
    final receipt = agentMap(agentMap(detail['proposal'])['receipt']);
    expect(receipt['action'], 'document_create');
    final article = agentMap(
      await session.api.get('/api/v1/documents/${receipt['targetId']}'),
    );
    expect(jsonEncode(article['content']), contains('补充后的隔离卡片原文'));
  });
  await _tap(tester, find.text('返回产物'));
  await _wait(tester, () => pane.evaluate().isEmpty, '返回关闭无产物时的审阅面板');
}

Future<void> _exerciseWorkspaceOutput(
  WidgetTester tester,
  SessionController session,
  Finder composer,
) async {
  const name = 'native-research-result.md';
  const svgName = 'native-workspace-preview.svg';
  const htmlName = 'native-workspace-preview.html';
  const tableName = 'native-workspace-preview.tsv';
  const codeName = 'native-workspace-preview.ts';
  const code = 'const answer: number = 42;\r\nconst label = "<标记>📝";';
  const sourceName = 'native-workspace-source.txt';
  const source = '从执行记录定位的私有源文件';
  const html =
      '<p>隔离工作台 HTML</p>'
      '<style>.unused { background-image: url(https://static.example.test/image.png); }</style>';
  final table = [
    List.generate(51, (index) => '字段 $index').join('\t'),
    for (var index = 0; index < 201; index++) '结果 $index\t"包含\t制表符"',
  ].join('\r\n');
  const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40">'
      '<rect width="80" height="40" fill="#08708a"/></svg>';
  const goal = '原生产物验收：生成研究产物';
  const targetTitle = '原生验收已有研究文章';
  const createdTitle = '基于产物的原生验收文章';
  late Map<String, dynamic> targetDocument;
  late String conversationId, conversationTitle;
  late Map<String, dynamic> outputRef;
  final assetIds = <String, String>{};
  final outputIds = <String, String>{};
  await tester.runAsync(() async {
    targetDocument = agentMap(
      await session.api.post(
        '/api/v1/documents',
        data: {
          'operationId': _uuid.v4(),
          'title': targetTitle,
          'content': {
            'schemaVersion': 4,
            'editor': {
              'type': 'doc',
              'content': [
                {
                  'type': 'paragraph',
                  'attrs': {'blockId': _uuid.v4()},
                  'content': [
                    {'type': 'text', 'text': '已有的正文'},
                  ],
                },
              ],
            },
          },
        },
      ),
    );
    final service = AssetService(session.api);
    for (final (file, mime, source) in [
      (
        name,
        'text/markdown',
        '# 研究产物正文\n\n![研究配图](https://example.invalid/workspace.png)',
      ),
      (svgName, 'image/svg+xml', svg),
      (htmlName, 'text/html', html),
      (tableName, 'text/tab-separated-values', table),
      (codeName, 'text/plain', code),
      (sourceName, 'text/plain', source),
    ]) {
      final asset = await service.upload(
        filename: file,
        mimeType: mime,
        bytes: Uint8List.fromList(utf8.encode(source)),
        kind: 'attachment',
      );
      assetIds[file] = asset['id'] as String;
    }
    final conversation = agentMap(
      await session.api.post(
        '$_agentPath/conversations',
        data: {'operationId': _uuid.v4()},
      ),
    );
    conversationId = conversation['id'] as String;
    await session.api.post(
      '$_agentPath/conversations/$conversationId/messages',
      data: {'operationId': _uuid.v4(), 'action': 'new_task', 'content': goal},
    );
    var task = await _readTask(session, conversationId, goal);
    final deadline = DateTime.now().add(const Duration(seconds: 20));
    while (DateTime.now().isBefore(deadline) &&
        ['queued', 'running'].contains(task['status'])) {
      await Future<void>.delayed(const Duration(milliseconds: 100));
      task = await _readTask(session, conversationId, goal);
    }
    expect(task['status'], 'completed', reason: '${task['blocker']}');
    final conversations = agentList(
      await session.api.get('$_agentPath/conversations'),
    );
    conversationTitle =
        conversations.singleWhere(
              (item) => item['id'] == conversationId,
            )['title']
            as String;
    final trace = agentMap(
      await session.api.get('$_agentPath/tasks/${task['id']}/execution-items'),
    );
    expect(
      agentList(trace['items']).map((item) => item['name']),
      containsAll(['read_file', 'write_file']),
    );
    final workspace = agentMap(
      await session.api.get('$_agentPath/tasks/${task['id']}/workspace'),
    );
    final outputs = agentList(workspace['outputs']);
    expect(outputs, hasLength(assetIds.length));
    for (final output in outputs) {
      final file = output['fileName'] as String;
      outputIds[file] = output['id'] as String;
      expect(output['assetId'], assetIds[file]);
      expect(
        output['workspacePath'],
        file == sourceName ? 'workspace/$file' : 'outputs/$file',
      );
      if (file == name) {
        outputRef = {
          'refType': 'output',
          'sourceTaskId': task['id'],
          'outputId': output['id'],
          'version': output['version'],
          'sha256': output['sha256'],
          'relativePath': output['relativePath'],
        };
      }
    }
  });

  final agent = find.byType(AgentScreen);
  if (agent.evaluate().isNotEmpty) {
    await _openKnowledgeBase(tester);
    await _wait(tester, () => agent.evaluate().isEmpty, '离开旧会话');
  }
  await _tap(
    tester,
    find.byKey(ValueKey(Platform.isAndroid ? 'mobile-nav-agent' : 'nav-agent')),
  );
  await _tap(
    tester,
    find.descendant(
      of: find.byType(ListTile),
      matching: find.text(conversationTitle),
    ),
  );
  await _wait(
    tester,
    () => find.text(svgName).evaluate().isNotEmpty,
    '打开已完成的产物会话',
  );

  final pane = find.byKey(const ValueKey('agent-workspace-pane'));
  if (pane.evaluate().isEmpty) {
    await _tap(tester, find.byKey(const ValueKey('agent-canvas-toggle')));
  }
  await _wait(tester, () => pane.evaluate().isNotEmpty, '打开右侧产物预览面板');
  await _tap(
    tester,
    find.byKey(ValueKey(Platform.isAndroid ? 'mobile-nav-agent' : 'nav-agent')),
  );
  await _wait(
    tester,
    () =>
        find.text('Agent 首页').evaluate().isNotEmpty && pane.evaluate().isEmpty,
    '预览打开时按全局 Agent 返回首页',
  );
  await _tap(
    tester,
    find.descendant(
      of: find.byType(ListTile),
      matching: find.text(conversationTitle),
    ),
  );
  await _wait(tester, () => pane.evaluate().isNotEmpty, '重新进入后保留产物预览');

  final compact =
      MediaQuery.sizeOf(tester.element(pane)).width <
      kCompactViewportBreakpoint;
  Future<void> selectOutput(String file) async {
    if (compact) await _tap(tester, find.byTooltip('浏览产物、文件和终端'));
    await _tap(
      tester,
      find.byKey(ValueKey('agent-canvas-output-${outputIds[file]}')),
    );
  }

  await selectOutput(svgName);
  await _wait(
    tester,
    () => find
        .byWidgetPredicate(
          (widget) =>
              widget is WorkspaceIconButton &&
              widget.tooltip == '放大' &&
              widget.onPressed != null,
        )
        .evaluate()
        .isNotEmpty,
    '通过 Java 读取 SVG 并完成图像解码',
  );
  await _tap(tester, find.text('源码'));
  expect(find.text(svg, findRichText: true), findsOneWidget);

  await selectOutput(htmlName);
  final resources = find.widgetWithText(ShadSwitch, '加载外部资源');
  final settings = find.byTooltip('预览设置');
  await _wait(
    tester,
    () => (compact ? settings : resources).evaluate().isNotEmpty,
    'HTML 提供外部资源设置',
  );
  await _tap(tester, find.text('源码'));
  expect(find.text(html, findRichText: true), findsOneWidget);
  await _tap(tester, find.text('预览'));
  for (final enabled in [true, false]) {
    if (compact) {
      await _tap(tester, settings);
      final option = find.byType(CheckedPopupMenuItem<bool>);
      expect(
        tester.widget<CheckedPopupMenuItem<bool>>(option).checked,
        enabled,
      );
      await _tap(tester, option);
    } else {
      expect(tester.widget<ShadSwitch>(resources).value, enabled);
      await _tap(tester, resources);
    }
  }

  await selectOutput(tableName);
  await _wait(
    tester,
    () => find.text('200 行 · 50 列 · TSV（已截断预览）').evaluate().isNotEmpty,
    '显示 TSV 预览限制',
  );
  expect(find.text('字段 0'), findsOneWidget);
  await _tap(tester, find.text('源码'));
  expect(find.text(table), findsOneWidget);
  await _tap(tester, find.byTooltip('关闭预览'));
  await _tap(tester, find.byKey(const ValueKey('agent-execution-toggle')));
  await _tap(tester, find.text('查看完整记录'));
  final sourcePath = find.text('workspace/$sourceName');
  final sourceExecution = find.ancestor(
    of: sourcePath,
    matching: find.byWidgetPredicate(
      (widget) =>
          widget.key is ValueKey<String> &&
          (widget.key! as ValueKey<String>).value.startsWith(
            'agent-execution-item-',
          ),
    ),
  );
  await _tap(
    tester,
    find.descendant(of: sourceExecution, matching: find.byTooltip('查看执行详情')),
  );
  await _wait(
    tester,
    () => find.text('合成工作区文件调用').evaluate().isNotEmpty,
    '读取已保存的执行详情',
  );
  await _tap(tester, find.text('关闭'));
  await _tap(tester, sourcePath);
  await _wait(
    tester,
    () => find.text(source).evaluate().isNotEmpty,
    '从执行轨迹打开私有源文件',
  );
  await _tap(tester, find.byTooltip('关闭预览'));
  await _tap(tester, find.text('查看完整记录'));
  await _tap(tester, find.text('outputs/$codeName'));
  final coloredCode = find.byWidgetPredicate(
    (widget) =>
        widget is SelectableText &&
        widget.textSpan?.toPlainText() == code &&
        (widget.textSpan?.children?.whereType<TextSpan>().any(
              (span) => span.text == 'const' && span.style?.color != null,
            ) ??
            false),
  );
  await _wait(
    tester,
    () => coloredCode.evaluate().isNotEmpty,
    'TypeScript 关键字高亮，源码字节解码后保持原样',
  );
  expect(find.text('TypeScript'), findsOneWidget);
  await _tap(tester, find.byTooltip('关闭预览'));

  final targetId = targetDocument['id'] as String;
  final revision = targetDocument['revision'] as int;
  for (final (action, articleGoal, kind, taskCount) in [
    ('作为新文章草稿（进入审批）', '原生验收：基于研究产物起草新文章', 'document_create', 2),
    ('插入到已有文章（进入审批）', '原生验收：把研究产物插入原有文章', 'document_edit', 3),
  ]) {
    await _wait(tester, () {
      final field = composer.evaluate().singleOrNull?.widget;
      return field is TextField &&
          !field.readOnly &&
          field.controller?.text.isEmpty == true;
    }, '上一条任务已受理且输入框已清空');
    await _tap(tester, composer);
    await tester.enterText(composer, articleGoal);
    await _wait(
      tester,
      () => tester.widget<TextField>(composer).controller?.text == articleGoal,
      '$action：写入产物操作前的现有输入',
    );
    final sourceOutput = find.byKey(
      ValueKey('agent-artifact-card-${outputIds[name]}'),
    );
    final transcript = find
        .descendant(
          of: find.byType(AgentThreadView),
          matching: find.byType(Scrollable),
        )
        .first;
    await tester.scrollUntilVisible(
      sourceOutput,
      -240,
      scrollable: transcript,
      maxScrolls: 8,
    );
    await _tap(tester, sourceOutput);
    final preview = find.textContaining('研究产物正文', findRichText: true);
    await _wait(
      tester,
      () => preview.evaluate().isNotEmpty,
      '通过 Java 读取私有产物正文',
    );
    expect(
      find.textContaining('[图片：研究配图]', findRichText: true),
      findsOneWidget,
    );
    await _tap(tester, compact ? find.byTooltip('更多产物操作') : find.text('写入文章'));
    await _tap(tester, find.text(action));
    final inserting = kind == 'document_edit';
    if (inserting) {
      final picker = find.widgetWithText(AlertDialog, '选择目标文章');
      final query = find.descendant(
        of: picker,
        matching: find.byType(TextField),
      );
      await _tap(tester, query);
      await tester.enterText(query, targetTitle);
      await _tap(
        tester,
        find.descendant(of: picker, matching: find.byTooltip('搜索')),
      );
      await _tap(tester, find.widgetWithText(InkWell, targetTitle));
    }
    final sourceChip = find.text('来源 · $name · v${outputRef['version']}');
    final targetChip = find.text(
      inserting ? '目标 · $targetTitle · r$revision' : '目标 · 新文章草稿',
    );
    await _wait(
      tester,
      () =>
          sourceChip.evaluate().isNotEmpty && targetChip.evaluate().isNotEmpty,
      '显示所选产物版本与文章目标',
    );
    expect(tester.widget<TextField>(composer).controller?.text, articleGoal);
    if (pane.evaluate().isNotEmpty) {
      expect(preview, findsOneWidget);
      await _tap(tester, find.byTooltip('关闭预览'));
    }
    await tester.runAsync(() async {
      final snapshot = agentMap(
        await session.api.get(
          '$_agentPath/conversations/$conversationId/snapshot',
        ),
      );
      expect(agentList(snapshot['tasks']), hasLength(taskCount - 1));
    });
    final status = tester.widgetList<AgentStatusBanner>(
      find.byType(AgentStatusBanner),
    );
    expect(
      tester.widget<AgentComposerCard>(find.byType(AgentComposerCard)).canSend,
      isTrue,
      reason: status.map((banner) => banner.message).join('\n'),
    );
    await _tap(tester, find.byTooltip('发送'));
    final applied = await tester.runAsync(() async {
      Map<String, dynamic>? submitted;
      Map<String, dynamic>? proposal;
      final deadline = DateTime.now().add(const Duration(seconds: 20));
      while (DateTime.now().isBefore(deadline)) {
        final snapshot = agentMap(
          await session.api.get(
            '$_agentPath/conversations/$conversationId/snapshot',
          ),
        );
        submitted = agentList(snapshot['tasks'])
            .where((task) => task['goal'] == articleGoal)
            .singleOrNull;
        proposal = agentList(submitted?['proposals'])
            .where(
              (item) => item['kind'] == kind && item['status'] == 'pending',
            )
            .singleOrNull;
        if (proposal != null &&
            submitted?['status'] == 'waiting_confirmation') {
          final user = agentList(snapshot['messages'])
              .singleWhere((message) => message['content'] == articleGoal);
          expect(agentList(user['references']), contains(equals(outputRef)));
          if (inserting) {
            expect(
              agentList(user['references']),
              contains(
                equals({
                  'refType': 'document',
                  'documentId': targetId,
                  'revision': revision,
                }),
              ),
            );
          }
          expect(agentList(snapshot['tasks']), hasLength(taskCount));
          break;
        }
        if (submitted?['status'] == 'blocked') break;
        await Future<void>.delayed(const Duration(milliseconds: 100));
      }
      expect(proposal, isNotNull, reason: '$action：${submitted?['blocker']}');
      expect(submitted?['status'], 'waiting_confirmation');
      final before = agentMap(
        await session.api.get('/api/v1/documents/$targetId'),
      );
      expect(before['revision'], revision);
      expect(jsonEncode(before['content']), isNot(contains('研究产物正文')));
      if (!inserting) {
        final documents = agentList(
          await session.api.get('/api/v1/document-tree'),
        );
        expect(
          documents.map((document) => document['title']),
          isNot(contains(createdTitle)),
        );
      }

      final approved = agentMap(
        await session.api.post(
          '$_agentPath/proposals/${proposal!['id']}/confirm',
          data: {'operationId': _uuid.v4(), 'digest': proposal['digest']},
        ),
      );
      expect(approved['status'], 'applied');
      final receipt = agentMap(approved['receipt']);
      expect(receipt['action'], kind);
      final written = agentMap(
        await session.api.get('/api/v1/documents/${receipt['targetId']}'),
      );
      expect(jsonEncode(written['content']), contains('研究产物正文'));
      if (inserting) {
        expect(receipt['targetId'], targetId);
        expect(written['revision'], revision + 1);
        expect(jsonEncode(written['content']), contains('已有的正文'));
      } else {
        expect(written['title'], createdTitle);
      }
      var finished = await _readTask(session, conversationId, articleGoal);
      final resumeDeadline = DateTime.now().add(const Duration(seconds: 15));
      while (DateTime.now().isBefore(resumeDeadline) &&
          [
            'queued',
            'running',
            'waiting_confirmation',
          ].contains(finished['status'])) {
        await Future<void>.delayed(const Duration(milliseconds: 100));
        finished = await _readTask(session, conversationId, articleGoal);
      }
      expect(finished['status'], 'completed', reason: '${finished['blocker']}');
      return true;
    });
    expect(applied, isTrue);
  }
}

Future<void> _exerciseMemorySettings(
  WidgetTester tester,
  SessionController session,
  String conversationId,
  Finder composer,
) async {
  final settings = find.byType(SettingsScreen);
  await _tap(tester, find.byTooltip('Agent 设置'));
  final memoryTab = find.descendant(of: settings, matching: find.text('记忆'));
  await _wait(tester, () => memoryTab.evaluate().isNotEmpty, '记忆设置分类可选择');
  await _tap(tester, memoryTab);
  final toggle = find.byKey(const ValueKey('agent-memory-enabled-switch'));
  await _wait(tester, () {
    final control = toggle.evaluate().singleOrNull?.widget;
    return control is ShadSwitch && control.value && control.enabled;
  }, '长期记忆已启用');

  await _tap(
    tester,
    find.descendant(of: settings, matching: find.byTooltip('返回工作区')),
  );
  const goals = ['以后我的周报先写进展。', '以后我的月报要列出风险。'];
  for (final goal in goals) {
    await _tap(tester, composer);
    await tester.enterText(composer, goal);
    await _tap(tester, find.byTooltip('发送'));
    await tester.runAsync(() async {
      final until = DateTime.now().add(const Duration(seconds: 30));
      while (DateTime.now().isBefore(until)) {
        final entries = agentList(
          await session.api.get('$_agentPath/memories'),
        );
        if (entries.any((row) => goal.contains(row['content'] as String))) {
          return;
        }
        await Future<void>.delayed(const Duration(milliseconds: 100));
      }
      fail('对话没有保存对应偏好');
    });
    await tester.pumpAndSettle();
  }
  await _tap(tester, find.byTooltip('Agent 设置'));
  await _tap(tester, memoryTab);
  await _wait(
    tester,
    () => find.byTooltip('更多记忆操作').evaluate().isNotEmpty,
    '对话记忆可管理',
  );
  await tester.runAsync(() async {
    final entries = agentList(await session.api.get('$_agentPath/memories'));
    expect(entries.length, 2);
    expect(entries.map((row) => row['sourceConversationId']).toSet(), {
      conversationId,
    });
    expect(
      agentMap(await session.api.get('$_agentPath/memory-settings'))['enabled'],
      isTrue,
    );
  });

  for (final confirm in [false, true]) {
    await _tap(tester, find.byTooltip('更多记忆操作'));
    await tester.pumpAndSettle();
    await _tap(tester, find.widgetWithText(PopupMenuItem<String>, '清空全部'));
    await _wait(
      tester,
      () => find.text('清空全部 2 条记忆？').evaluate().isNotEmpty,
      '批量清空确认',
    );
    final decision = find.descendant(
      of: find.byType(AlertDialog),
      matching: find.text(confirm ? '确认清空全部记忆' : '取消'),
    );
    await _tap(tester, decision);
    await tester.pumpAndSettle();
    if (confirm) {
      await _wait(
        tester,
        () => find.text('还没有记忆').evaluate().isNotEmpty,
        '记忆列表刷新',
      );
    }
    await tester.runAsync(() async {
      expect(
        agentList(await session.api.get('$_agentPath/memories')),
        hasLength(confirm ? 0 : 2),
      );
      expect(
        agentMap(
          await session.api.get('$_agentPath/memory-settings'),
        )['enabled'],
        isTrue,
      );
    });
  }
  await _tap(
    tester,
    find.descendant(of: settings, matching: find.byTooltip('返回工作区')),
  );
  await _wait(tester, () => settings.evaluate().isEmpty, '返回原会话');
}

Future<Map<String, dynamic>> _readTask(
  SessionController session,
  String id,
  String goal,
) async {
  final snapshot = agentMap(
    await session.api.get('$_agentPath/conversations/$id/snapshot'),
  );
  return agentList(snapshot['tasks'])
      .singleWhere((task) => task['goal'] == goal);
}

Future<void> _openKnowledgeBase(WidgetTester tester) async {
  if (Platform.isAndroid) {
    await SystemChannels.textInput.invokeMethod<void>('TextInput.hide');
    await tester.pump(const Duration(milliseconds: 400));
  }
  final nav = find.byKey(
    ValueKey(Platform.isAndroid ? 'mobile-nav-documents' : 'nav-documents'),
  );
  await _tap(tester, nav);
}

Future<void> _tap(WidgetTester tester, Finder finder) async {
  final label = finder.describeMatch(Plurality.one);
  await _wait(tester, () => finder.evaluate().isNotEmpty, label);
  await tester.pump(const Duration(milliseconds: 300));
  await Scrollable.ensureVisible(tester.element(finder), alignment: 0.5);
  await tester.pump();
  final tappable = finder.hitTestable();
  await _wait(tester, () => tappable.evaluate().isNotEmpty, label);
  await tester.tap(tappable);
  await tester.pump();
}

Future<void> _wait(
  WidgetTester tester,
  bool Function() done,
  String step,
) async {
  final deadline = DateTime.now().add(const Duration(seconds: 20));
  while (!done() && DateTime.now().isBefore(deadline)) {
    await tester.pump(const Duration(milliseconds: 100));
  }
  if (!done()) {
    final labels = tester
        .widgetList<Text>(find.byType(Text))
        .map((text) => text.data)
        .nonNulls
        .take(60)
        .join('、');
    fail('$step。当前界面 $labels');
  }
}
