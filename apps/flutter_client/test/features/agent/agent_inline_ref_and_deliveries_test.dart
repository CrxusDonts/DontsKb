import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/features/agent/agent_citations.dart';
import 'package:dontskb_client/features/agent/agent_inline_ref.dart';
import 'package:dontskb_client/features/agent/agent_markdown_view.dart';
import 'package:dontskb_client/features/agent/agent_protocol.dart';
import 'package:dontskb_client/features/agent/agent_task_deliveries.dart';
import 'package:dontskb_client/features/agent/agent_thread_view.dart';
import 'package:dontskb_client/features/agent/agent_workspace_data.dart';
// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

Widget _wrapApp(Widget child) => buildWorkspaceShadApp(
  themeMode: ThemeMode.light,
  appBuilder: (_) => MaterialApp(
    theme: workspaceTheme(Brightness.light),
    home: Scaffold(body: SingleChildScrollView(child: child)),
  ),
);

void main() {
  group('parseAgentInlineRef', () {
    test('parses canonical output, doc, and capture URIs', () {
      expect(
        parseAgentInlineRef('dontskb-ref:output:task-1/out-2'),
        const AgentInlineRef.output(taskId: 'task-1', outputId: 'out-2'),
      );
      expect(
        parseAgentInlineRef('dontskb-ref:doc:doc-42'),
        const AgentInlineRef.document(documentId: 'doc-42'),
      );
      expect(
        parseAgentInlineRef('dontskb-ref:capture:cap-9'),
        const AgentInlineRef.capture(captureId: 'cap-9'),
      );
      expect(
        parseAgentInlineRef('dontskb-ref:doc:Doc_Case'),
        const AgentInlineRef.document(documentId: 'Doc_Case'),
      );
    });

    test('returns null for uppercase scheme, path traversal, or non-canonical dontskb-ref URIs', () {
      expect(isAgentInlineRefUrl('DONTSKB-REF:doc:Doc_Case'), isTrue);
      expect(isAgentInlineRefUrl('DONTSKB-REF:o99'), isTrue);
      for (final raw in const <String>[
        'dontskb-ref:o99',
        'DONTSKB-REF:doc:Doc_Case',
        'DONTSKB-REF:o99',
        'dontskb-ref:',
        'dontskb-ref:output:onlyone',
        'dontskb-ref:output:/o1',
        'dontskb-ref:output:t1/',
        'dontskb-ref:output:t1/o1/extra',
        'dontskb-ref:output:../out-1',
        'dontskb-ref:output:./out-1',
        'dontskb-ref:output:t1/..',
        'dontskb-ref:output:t1/.',
        'dontskb-ref:doc:',
        'dontskb-ref:doc:.',
        'dontskb-ref:doc:..',
        'dontskb-ref:doc:a/b',
        'dontskb-ref:capture:',
        'dontskb-ref:capture:.',
        'dontskb-ref:capture:..',
        'dontskb-ref:unknown:123',
        'dontskb-ref:doc:with space',
        'https://example.com',
      ]) {
        expect(parseAgentInlineRef(raw), isNull, reason: 'Expected null: $raw');
      }
    });

    test('dispatchAgentInlineRef resolves outputs from deliveries when absent from workspaceOutputs', () {
      final openedOutputs = <(String, Map<String, dynamic>)>[];
      final openedRefs = <Map<String, dynamic>>[];

      dispatchAgentInlineRef(
        const AgentInlineRef.output(taskId: 't-deliv', outputId: 'out-9'),
        currentTask: const {
          'id': 't-deliv',
          'deliveries': [
            {
              'kind': 'output',
              'status': 'delivered',
              'label': 'report.html',
              'ref': {
                'refType': 'output',
                'sourceTaskId': 't-deliv',
                'outputId': 'out-9',
                'version': 2,
                'relativePath': 'outputs/report.html',
              },
            },
          ],
        },
        onOpenWorkspaceOutput: (taskId, output) =>
            openedOutputs.add((taskId, output)),
        onOpenWorkRef: openedRefs.add,
      );

      expect(openedOutputs, hasLength(1));
      expect(openedOutputs.single.$1, 't-deliv');
      expect(openedOutputs.single.$2['id'], 'out-9');
      expect(openedOutputs.single.$2['version'], 2);
      expect(openedRefs, isEmpty);
    });
  });

  group('AgentMarkdownView dontskb-ref inline pills', () {
    testWidgets(
      'renders output, doc, and capture pills alongside dontskb-material citations and invokes callbacks',
      (tester) async {
        final openedRefs = <AgentInlineRef>[];
        final shownMaterials = <Map<String, dynamic>>[];
        var launchFailed = false;

        const usedSources = <Map<String, dynamic>>[
          {
            'sourceTaskId': 't1',
            'material': {'id': 'm1', 'title': '设计规范'},
          },
        ];

        const markdown =
            '已生成 [dashboard.html](dontskb-ref:output:t1/out-html)，'
            '并参考 [架构文档](dontskb-ref:doc:doc-7)、'
            '[灵感卡片](dontskb-ref:capture:cap-3) 以及 [设计规范](dontskb-material:m1)。';

        await tester.pumpWidget(
          _wrapApp(
            AgentMarkdownView(
              data: markdown,
              usedSources: usedSources,
              onShowMaterial: shownMaterials.add,
              onOpenInlineRef: openedRefs.add,
              onLinkLaunchFailed: () => launchFailed = true,
            ),
          ),
        );
        await tester.pumpAndSettle();

        final outputChip = find.byKey(
          const ValueKey('agent-inline-ref-output:t1/out-html'),
        );
        final docChip = find.byKey(
          const ValueKey('agent-inline-ref-doc:doc-7'),
        );
        final captureChip = find.byKey(
          const ValueKey('agent-inline-ref-capture:cap-3'),
        );
        final citationChip = find.byKey(
          const ValueKey('agent-inline-citation-m1'),
        );

        expect(outputChip, findsOneWidget);
        expect(docChip, findsOneWidget);
        expect(captureChip, findsOneWidget);
        expect(citationChip, findsOneWidget);
        expect(
          find.descendant(
            of: outputChip,
            matching: find.byIcon(LucideIcons.globe),
          ),
          findsOneWidget,
        );
        expect(
          find.descendant(
            of: docChip,
            matching: find.byIcon(LucideIcons.fileText),
          ),
          findsOneWidget,
        );
        expect(
          find.descendant(
            of: captureChip,
            matching: find.byIcon(LucideIcons.inbox),
          ),
          findsOneWidget,
        );
        expect(find.byType(AgentInlineCitationChip), findsOneWidget);

        await tester.tap(outputChip);
        await tester.tap(docChip);
        await tester.tap(captureChip);
        await tester.pumpAndSettle();

        expect(openedRefs, const <AgentInlineRef>[
          AgentInlineRef.output(taskId: 't1', outputId: 'out-html'),
          AgentInlineRef.document(documentId: 'doc-7'),
          AgentInlineRef.capture(captureId: 'cap-3'),
        ]);
        expect(launchFailed, isFalse);
      },
    );

    testWidgets(
      'quietly degrades unverified dontskb-ref URIs to plain text without unverified suffix or external launch',
      (tester) async {
        final openedRefs = <AgentInlineRef>[];
        var launchFailed = false;

        await tester.pumpWidget(
          _wrapApp(
            AgentMarkdownView(
              data: '请查看 [未展开对象](dontskb-ref:o99)、[坏路径](dontskb-ref:output:../out-1) 和 [大写协议](DONTSKB-REF:doc:doc-1)。',
              onOpenInlineRef: openedRefs.add,
              onLinkLaunchFailed: () => launchFailed = true,
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.byType(AgentInlineRefChip), findsNothing);
        expect(find.text('未展开对象'), findsOneWidget);
        expect(find.text('坏路径'), findsOneWidget);
        expect(find.text('大写协议'), findsOneWidget);
        expect(find.textContaining('来源未核实'), findsNothing);

        await tester.tap(find.text('未展开对象'));
        await tester.tap(find.text('坏路径'));
        await tester.tap(find.text('大写协议'));
        await tester.pumpAndSettle();
        expect(openedRefs, isEmpty);
        expect(launchFailed, isFalse);
      },
    );
  });

  group('AgentThreadView inline ref routing', () {
    testWidgets(
      'routes matched output refs to onOpenWorkspaceOutput and unmatched/doc/capture refs to onOpenWorkRef',
      (tester) async {
        final openedOutputs = <(String, Map<String, dynamic>)>[];
        final openedWorkRefs = <Map<String, dynamic>>[];

        final snapshot = AgentSnapshot(
          const {'id': 'conv-1', 'title': '产物引用'},
          const [
            {
              'id': 't0',
              'goal': '前置任务',
              'goalRevision': 1,
              'status': 'completed',
              'workspaceOutputs': [
                {
                  'id': 'prev-out',
                  'fileName': 'summary.md',
                  'relativePath': 'outputs/summary.md',
                  'role': 'output',
                  'sourceKind': 'explicit',
                  'version': 1,
                  'contentType': 'text/markdown',
                },
              ],
            },
            {
              'id': 't1',
              'goal': '生成页面',
              'goalRevision': 1,
              'status': 'completed',
              'answer':
                  '主产物 [交互页](dontskb-ref:output:t1/curr-out)、'
                  '前置 [摘要](dontskb-ref:output:t0/prev-out)、'
                  '远端 [外部产物](dontskb-ref:output:t9/missing)、'
                  '文章 [设计稿](dontskb-ref:doc:doc-1)、'
                  '收集 [摘录](dontskb-ref:capture:cap-2) 以及 [未核实](dontskb-ref:o99)。',
              'workspaceOutputs': [
                {
                  'id': 'curr-out',
                  'fileName': 'report.html',
                  'relativePath': 'outputs/report.html',
                  'role': 'output',
                  'sourceKind': 'explicit',
                  'version': 4,
                  'contentType': 'text/html',
                },
              ],
            },
          ],
          1,
          messages: const [
            {
              'id': 'm-user',
              'role': 'user',
              'content': '生成页面',
              'linkedTaskId': 't1',
            },
            {
              'id': 'm-assistant',
              'role': 'assistant',
              'content':
                  '主产物 [交互页](dontskb-ref:output:t1/curr-out)、'
                  '前置 [摘要](dontskb-ref:output:t0/prev-out)、'
                  '远端 [外部产物](dontskb-ref:output:t9/missing)、'
                  '文章 [设计稿](dontskb-ref:doc:doc-1)、'
                  '收集 [摘录](dontskb-ref:capture:cap-2) 以及 [未核实](dontskb-ref:o99)。',
              'linkedTaskId': 't1',
            },
          ],
        );

        await tester.pumpWidget(
          MaterialApp(
            theme: workspaceTheme(Brightness.light),
            home: Scaffold(
              body: AgentThreadView(
                snapshot: snapshot,
                onOpenWorkspaceOutput: (taskId, output) =>
                    openedOutputs.add((taskId, output)),
                onOpenWorkRef: openedWorkRefs.add,
                runBuilder: (context, task, answer, menu) =>
                    answer ?? const SizedBox.shrink(),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        // Resolved output metadata supplies HTML globe icon even when link text has no extension.
        final currChip = find.byKey(
          const ValueKey('agent-inline-ref-output:t1/curr-out'),
        );
        expect(
          find.descendant(
            of: currChip,
            matching: find.byIcon(LucideIcons.globe),
          ),
          findsOneWidget,
        );

        await tester.tap(currChip);
        await tester.tap(
          find.byKey(const ValueKey('agent-inline-ref-output:t0/prev-out')),
        );
        await tester.tap(
          find.byKey(const ValueKey('agent-inline-ref-output:t9/missing')),
        );
        await tester.tap(
          find.byKey(const ValueKey('agent-inline-ref-doc:doc-1')),
        );
        await tester.tap(
          find.byKey(const ValueKey('agent-inline-ref-capture:cap-2')),
        );
        await tester.pumpAndSettle();

        expect(openedOutputs.map((e) => (e.$1, e.$2['id'])).toList(), const [
          ('t1', 'curr-out'),
          ('t0', 'prev-out'),
        ]);
        expect(openedWorkRefs, const <Map<String, dynamic>>[
          {'refType': 'output', 'sourceTaskId': 't9', 'outputId': 'missing'},
          {'refType': 'document', 'documentId': 'doc-1'},
          {'refType': 'capture', 'captureId': 'cap-2'},
        ]);
        expect(find.text('未核实'), findsOneWidget);
        expect(find.textContaining('来源未核实'), findsNothing);
      },
    );
  });

  group('AgentTaskDeliveries filtering and AgentTaskDeliveryEntries UI', () {
    test('separates explicit deliverables from auto_scan process PNGs while keeping workspace files complete', () {
      final task = <String, dynamic>{
        'id': 't-html',
        'goalRevision': 1,
        'status': 'completed',
        'workspaceOutputs': [
          {
            'id': 'out-html',
            'fileName': 'architecture.html',
            'relativePath': 'outputs/architecture.html',
            'role': 'output',
            'sourceKind': 'explicit',
            'version': 4,
            'contentType': 'text/html',
          },
          for (var i = 1; i <= 5; i++)
            {
              'id': 'png-$i',
              'fileName': 'verify-$i.png',
              'relativePath': 'outputs/verify-$i.png',
              'role': 'output',
              'sourceKind': 'auto_scan',
              'version': 1,
              'contentType': 'image/png',
            },
        ],
        'deliveries': [
          {
            'deliveryId': 'd-html',
            'kind': 'output',
            'status': 'delivered',
            'required': true,
            'ref': {
              'refType': 'output',
              'sourceTaskId': 't-html',
              'outputId': 'out-html',
              'version': 4,
            },
          },
        ],
      };

      final deliveries = AgentTaskDeliveries.fromTask(task);
      expect(deliveries.primaryFile?.name, 'architecture.html');
      expect(deliveries.files, isEmpty);
      expect(deliveries.secondaryFiles.map((f) => f.name).toList(), [
        'verify-1.png',
        'verify-2.png',
        'verify-3.png',
        'verify-4.png',
        'verify-5.png',
      ]);

      // Right-side workspace Files tab still sees every sandbox file.
      final workspace = AgentWorkspaceData.fromJson(task, {
        'taskId': 't-html',
        'goalRevision': 1,
        'outputs': task['workspaceOutputs'],
        'files': task['workspaceOutputs'],
      });
      expect(workspace.files, hasLength(6));
    });

    test('filters auto_scan PNGs when explicit deliverable is declared via draft output delivery', () {
      final deliveries = AgentTaskDeliveries.fromTask({
        'id': 't-draft',
        'status': 'completed',
        'workspaceOutputs': [
          {
            'id': 'o-draft',
            'fileName': 'draft.html',
            'relativePath': 'outputs/draft.html',
            'role': 'output',
            'sourceKind': 'auto_scan',
            'version': 1,
            'contentType': 'text/html',
          },
          {
            'id': 'o-png',
            'fileName': 'check.png',
            'relativePath': 'outputs/check.png',
            'role': 'output',
            'sourceKind': 'auto_scan',
            'version': 1,
            'contentType': 'image/png',
          },
        ],
        'deliveries': [
          {
            'deliveryId': 'd-draft',
            'kind': 'output',
            'status': 'draft',
            'required': false,
            'ref': {
              'refType': 'output',
              'sourceTaskId': 't-draft',
              'outputId': 'o-draft',
              'version': 1,
            },
          },
        ],
      });

      expect(deliveries.primaryFile?.name, 'draft.html');
      expect(deliveries.primaryFile?.status, 'draft');
      expect(deliveries.files, isEmpty);
      expect(deliveries.secondaryFiles.map((f) => f.name).toList(), [
        'check.png',
      ]);
    });

    test('keeps backward compatibility when a task has no explicit outputs or output deliveries', () {
      final single = AgentTaskDeliveries.fromTask({
        'id': 't-legacy-1',
        'status': 'completed',
        'workspaceOutputs': [
          {
            'id': 'auto-1',
            'fileName': 'notes.md',
            'relativePath': 'outputs/notes.md',
            'role': 'output',
            'sourceKind': 'auto_scan',
          },
        ],
      });
      expect(single.primaryFile?.name, 'notes.md');
      expect(single.files, isEmpty);
      expect(single.secondaryFiles, isEmpty);

      final multiple = AgentTaskDeliveries.fromTask({
        'id': 't-legacy-2',
        'status': 'completed',
        'workspaceOutputs': [
          {
            'id': 'auto-1',
            'fileName': 'a.png',
            'relativePath': 'outputs/a.png',
            'role': 'output',
            'sourceKind': 'auto_scan',
          },
          {
            'id': 'auto-2',
            'fileName': 'b.png',
            'relativePath': 'outputs/b.png',
            'role': 'output',
            'sourceKind': 'auto_scan',
          },
        ],
      });
      expect(multiple.primaryFile, isNull);
      expect(multiple.files.map((f) => f.name).toList(), ['a.png', 'b.png']);
      expect(multiple.secondaryFiles, isEmpty);
    });

    testWidgets(
      'renders de-ledgered artifact card without version/status/popup noise and collapses secondary PNGs behind 工作区文件 (5)',
      (tester) async {
        final openedOutputs = <Map<String, dynamic>>[];
        final deliveries = AgentTaskDeliveries.fromTask({
          'id': 't-ui',
          'status': 'completed',
          'workspaceOutputs': [
            {
              'id': 'out-html',
              'fileName': 'interactive.html',
              'relativePath': 'outputs/interactive.html',
              'role': 'output',
              'sourceKind': 'explicit',
              'version': 4,
              'contentType': 'text/html',
            },
            for (var i = 1; i <= 5; i++)
              {
                'id': 'png-$i',
                'fileName': 'step-$i.png',
                'relativePath': 'outputs/step-$i.png',
                'role': 'output',
                'sourceKind': 'auto_scan',
                'version': 1,
                'contentType': 'image/png',
              },
          ],
          'deliveries': [
            {
              'deliveryId': 'd-1',
              'kind': 'output',
              'status': 'delivered',
              'required': true,
              'ref': {
                'refType': 'output',
                'sourceTaskId': 't-ui',
                'outputId': 'out-html',
                'version': 4,
              },
            },
          ],
        });

        await tester.pumpWidget(
          _wrapApp(
            AgentTaskDeliveryEntries(
              deliveries: deliveries,
              onOpenWorkspaceOutput: openedOutputs.add,
              onOpenWorkRef: (_) {},
              onModifyOutput: (_) {},
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('interactive.html'), findsOneWidget);
        expect(find.text('HTML 交互页'), findsOneWidget);
        expect(find.text('v4'), findsNothing);
        expect(find.text('已交付'), findsNothing);
        expect(find.byType(PopupMenuButton<String>), findsNothing);
        expect(find.textContaining('任务文件'), findsNothing);

        final secondaryToggle = find.byKey(
          const ValueKey('agent-secondary-files-toggle'),
        );
        expect(secondaryToggle, findsOneWidget);
        expect(find.text('工作区文件 (5)'), findsOneWidget);
        expect(find.text('step-1.png'), findsNothing);

        await tester.tap(
          find.byKey(const ValueKey('agent-artifact-card-out-html')),
        );
        await tester.pumpAndSettle();
        expect(openedOutputs.map((o) => o['id']).toList(), ['out-html']);

        await tester.tap(secondaryToggle);
        await tester.pumpAndSettle();
        expect(find.text('step-1.png'), findsOneWidget);
        expect(find.text('step-5.png'), findsOneWidget);

        await tester.tap(
          find.byKey(const ValueKey('agent-artifact-card-png-3')),
        );
        await tester.pumpAndSettle();
        expect(openedOutputs.map((o) => o['id']).toList(), [
          'out-html',
          'png-3',
        ]);
      },
    );
  });
}
