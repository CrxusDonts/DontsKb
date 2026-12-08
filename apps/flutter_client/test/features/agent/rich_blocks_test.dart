import 'dart:convert';
import 'dart:io';

// Shares Flutter Material primitives with workspace test harnesses.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/features/agent/agent_ui_kit.dart';
import 'package:dontskb_client/features/agent/rich_blocks/rich_blocks.dart';

Widget _wrapWithTheme(
  Widget child, {
  Brightness brightness = Brightness.light,
}) {
  final mode = brightness == Brightness.dark ? ThemeMode.dark : ThemeMode.light;
  return buildWorkspaceShadApp(
    themeMode: mode,
    appBuilder: (_) => MaterialApp(
      theme: workspaceTheme(brightness),
      home: Scaffold(
        body: SingleChildScrollView(
          padding: const EdgeInsets.all(16),
          child: child,
        ),
      ),
    ),
  );
}

void main() {
  group('parseRichBlock schema parity', () {
    test('matches the shared editor Rich Block v1 cases', () {
      final fixture = File(
        '../../packages/editor/tests/fixtures/rich-blocks-v1.json',
      );
      final cases = jsonDecode(fixture.readAsStringSync()) as List;
      for (final item in cases.cast<Map<String, dynamic>>()) {
        final language = item['language'] as String;
        final parsed = parseRichBlock(language, item['source'] as String);
        expect(
          parsed is! RichBlockParseFailure,
          item['valid'],
          reason: item['name'] as String,
        );
        expect(parsed.language, language.trim().toLowerCase());
      }
    });

    test('parses single-series and multi-series charts strictly', () {
      final single = parseRichBlock(
        'dontskb-chart',
        jsonEncode({
          'type': 'horizontal-bar',
          'title': '季度对比',
          'unit': '万元',
          'data': [
            {'label': 'Q1', 'value': 120, 'note': '起步'},
            {'label': 'Q2', 'value': 185.5},
          ],
        }),
      );
      expect(single, isA<RichBlockParsedChart>());
      final chart = (single as RichBlockParsedChart).data;
      expect(chart.type, RichChartType.horizontalBar);
      expect(chart.data, hasLength(2));
      expect(chart.data!.first.note, '起步');

      final multi = parseRichBlock(
        'dontskb-chart',
        jsonEncode({
          'type': 'line',
          'categories': ['1月', '2月', '3月'],
          'series': [
            {
              'name': '访问',
              'values': [10, 20, 35],
            },
            {
              'name': '转化',
              'values': [2, 5, 9],
            },
          ],
        }),
      );
      expect(multi, isA<RichBlockParsedChart>());
      expect((multi as RichBlockParsedChart).data.isMultiSeries, isTrue);

      expect(
        parseRichBlock(
          'dontskb-chart',
          jsonEncode({
            'type': 'pie',
            'data': [
              {'label': 'A', 'value': -5},
            ],
          }),
        ),
        isA<RichBlockParseFailure>(),
      );
      expect(
        parseRichBlock(
          'dontskb-chart',
          jsonEncode({
            'type': 'line',
            'categories': ['1月', '2月'],
            'series': [
              {
                'name': '错位',
                'values': [1],
              },
            ],
          }),
        ),
        isA<RichBlockParseFailure>(),
      );
    });

    test('parses metrics, timeline, and tabs and rejects invalid payloads', () {
      final metrics = parseRichBlock(
        'dontskb-metrics',
        jsonEncode({
          'title': '关键指标',
          'columns': 3,
          'items': [
            {
              'label': '转化率',
              'value': '18.4%',
              'delta': '+2.1%',
              'trend': 'up',
              'note': '同比提升',
            },
          ],
        }),
      );
      expect(metrics, isA<RichBlockParsedMetrics>());

      final timeline = parseRichBlock(
        'dontskb-timeline',
        jsonEncode({
          'title': '演进计划',
          'items': [
            {'time': '2026 Q1', 'title': '立项', 'status': 'done', 'tag': '阶段一'},
            {'time': '2026 Q2', 'title': '上线', 'status': 'active'},
          ],
        }),
      );
      expect(timeline, isA<RichBlockParsedTimeline>());

      final tabs = parseRichBlock(
        'dontskb-tabs',
        jsonEncode({
          'title': '多视角结论',
          'tabs': [
            {
              'label': '业务视角',
              'summary': '重点先跑通转化闭环。',
              'items': ['缩短首屏等待', '强化数据对比'],
            },
            {'label': '技术视角', 'body': '前后端通过受控 JSON 块共享表达。'},
          ],
        }),
      );
      expect(tabs, isA<RichBlockParsedTabs>());

      expect(
        parseRichBlock(
          'dontskb-metrics',
          jsonEncode({'columns': 5, 'items': []}),
        ),
        isA<RichBlockParseFailure>(),
      );
      expect(
        parseRichBlock('dontskb-tabs', '{incomplete json'),
        isA<RichBlockParseFailure>(),
      );
    });
  });

  group('parseCalloutAlert', () {
    test('extracts GitHub alert kinds and ignores regular quotes', () {
      expect(parseCalloutAlert('[!NOTE] 这是一条说明')?.kind, AgentCalloutKind.note);
      expect(parseCalloutAlert('[!tip] 这是建议')?.kind, AgentCalloutKind.tip);
      expect(
        parseCalloutAlert('[!IMPORTANT]\n重要提示')?.kind,
        AgentCalloutKind.tip,
      );
      expect(
        parseCalloutAlert('[!WARNING] 风险警示')?.kind,
        AgentCalloutKind.warning,
      );
      expect(
        parseCalloutAlert('[!CAUTION] 高危提醒')?.kind,
        AgentCalloutKind.warning,
      );
      expect(parseCalloutAlert('普通引用段落'), isNull);
    });
  });

  group('Rich block widgets', () {
    testWidgets(
      'renders chart types and toggles between chart and data table',
      (tester) async {
        await tester.pumpWidget(
          _wrapWithTheme(
            RichBlockView(
              language: 'dontskb-chart',
              source: jsonEncode({
                'type': 'pie',
                'title': '渠道占比',
                'unit': '%',
                'data': [
                  {'label': '搜索', 'value': 55},
                  {'label': '直访', 'value': 45},
                ],
              }),
            ),
          ),
        );

        expect(find.text('渠道占比'), findsOneWidget);
        expect(find.textContaining('55.0%'), findsOneWidget);
        await tester.tap(find.text('数据表'));
        await tester.pumpAndSettle();
        expect(find.text('搜索'), findsOneWidget);
        expect(find.text('55 %'), findsOneWidget);

        await tester.pumpWidget(
          _wrapWithTheme(
            Column(
              children: <Widget>[
                RichBlockView(
                  language: 'dontskb-chart',
                  source: jsonEncode({
                    'type': 'bar',
                    'title': '季度对比',
                    'categories': ['Q1', 'Q2'],
                    'series': [
                      {
                        'name': '2025',
                        'values': [10, 20],
                      },
                      {
                        'name': '2026',
                        'values': [15, 28],
                      },
                    ],
                  }),
                ),
                RichBlockView(
                  language: 'dontskb-chart',
                  source: jsonEncode({
                    'type': 'line',
                    'title': '趋势',
                    'data': [
                      {'label': 'W1', 'value': 12},
                      {'label': 'W2', 'value': 18},
                    ],
                  }),
                ),
              ],
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(find.text('季度对比'), findsOneWidget);
        expect(find.text('趋势'), findsOneWidget);
        expect(tester.takeException(), isNull);
      },
    );

    testWidgets('renders metrics grid cleanly at narrow 340px viewport', (
      tester,
    ) async {
      await tester.binding.setSurfaceSize(const Size(340, 720));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      await tester.pumpWidget(
        _wrapWithTheme(
          RichBlockView(
            language: 'dontskb-metrics',
            source: jsonEncode({
              'title': '业务指标',
              'columns': 4,
              'items': [
                {
                  'label': '活跃用户',
                  'value': 1280,
                  'delta': '+12%',
                  'trend': 'up',
                },
                {
                  'label': '跳出率',
                  'value': '21%',
                  'delta': '-3%',
                  'trend': 'down',
                },
                {'label': '留存', 'value': '68%', 'trend': 'neutral'},
              ],
            }),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('活跃用户'), findsOneWidget);
      expect(find.text('1280'), findsOneWidget);
      expect(find.text('+12%'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('renders timeline and switches tabs in RichTabsBlock', (
      tester,
    ) async {
      await tester.pumpWidget(
        _wrapWithTheme(
          Column(
            children: <Widget>[
              RichBlockView(
                language: 'dontskb-timeline',
                source: jsonEncode({
                  'title': '里程碑',
                  'items': [
                    {'time': '阶段一', 'title': '需求梳理', 'status': 'done'},
                    {'time': '阶段二', 'title': '联调验收', 'status': 'active'},
                  ],
                }),
              ),
              const SizedBox(height: 16),
              RichBlockView(
                language: 'dontskb-tabs',
                source: jsonEncode({
                  'title': '分析视角',
                  'tabs': [
                    {
                      'label': '优势',
                      'summary': '响应流畅',
                      'items': ['无黑块'],
                    },
                    {'label': '待办', 'body': '等待接入主消息组件'},
                  ],
                }),
              ),
            ],
          ),
        ),
      );

      expect(find.text('需求梳理'), findsOneWidget);
      expect(find.text('响应流畅'), findsOneWidget);
      await tester.tap(find.text('待办'));
      await tester.pumpAndSettle();
      expect(find.text('等待接入主消息组件'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets(
      'RichMetricsBlock adapts columns by container width and aligns row heights cleanly',
      (tester) async {
        expect(RichMetricsBlock.resolveColumnCount(420, 3), 1);
        expect(RichMetricsBlock.resolveColumnCount(670, 3), 2);
        expect(RichMetricsBlock.resolveColumnCount(760, 3), 3);
        expect(RichMetricsBlock.resolveColumnCount(980, 4), 4);

        final source = jsonEncode({
          'columns': 3,
          'items': [
            {
              'label': '架构与参数规模',
              'value': 'DS 552B vs M4 2.74T',
              'delta': '激活参数：8B/16B vs 66B',
              'trend': 'neutral',
              'note': '两者均采用 MoE，支持约 1M 上下文',
            },
            {
              'label': 'BenchLeader 综合指数',
              'value': 'M4 69.9 vs DS 66.4',
              'delta': 'M4 领先 3.5 分（±4.2 误差内）',
              'trend': 'up',
              'note': '19 项可比独立基准中 M4 领先 18 项',
            },
            {
              'label': '吞吐与首答耗时（AA 实测）',
              'value': 'DS 169 vs M4 149 tok/s',
              'delta': '首答 42.4s vs 60.4s',
              'trend': 'neutral',
              'note': '均为各自最高推理档位测试结果',
            },
          ],
        });

        await tester.pumpWidget(
          _wrapWithTheme(
            Center(
              child: SizedBox(
                width: 670,
                child: RichBlockView(
                  language: 'dontskb-metrics',
                  source: source,
                ),
              ),
            ),
          ),
        );
        expect(find.text('架构与参数规模'), findsOneWidget);
        expect(find.text('M4 领先 3.5 分（±4.2 误差内）'), findsOneWidget);
        expect(tester.takeException(), isNull);
      },
    );

    testWidgets(
      'AgentRichCodeBlock handles rich toggle, streaming, prose wrap, and copy',
      (tester) async {
        String? copiedText;
        tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
          SystemChannels.platform,
          (call) async {
            if (call.method == 'Clipboard.setData') {
              copiedText = (call.arguments as Map)['text'] as String?;
            }
            return null;
          },
        );
        addTearDown(() {
          tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
            SystemChannels.platform,
            null,
          );
        });

        await tester.pumpWidget(
          _wrapWithTheme(
            Column(
              children: <Widget>[
                AgentRichCodeBlock(
                  language: 'dontskb-metrics',
                  code: jsonEncode({
                    'items': [
                      {'label': '延迟', 'value': '120ms'},
                    ],
                  }),
                ),
                const AgentRichCodeBlock(
                  language: 'dontskb-chart',
                  code: '{"type":"bar","data":[',
                  closed: false,
                  streaming: true,
                ),
                const AgentRichCodeBlock(
                  language: 'python',
                  code: 'print("hello world")',
                ),
                const AgentCalloutCard(
                  kind: AgentCalloutKind.tip,
                  body: '先在独立目录开发，避免并发修改冲突。',
                ),
              ],
            ),
            brightness: Brightness.dark,
          ),
        );

        expect(find.text('指标卡'), findsOneWidget);
        expect(find.text('120ms'), findsOneWidget);
        expect(find.text('正在生成图表…'), findsOneWidget);
        expect(find.text('python'), findsOneWidget);
        expect(find.text('建议'), findsOneWidget);

        await tester.tap(find.text('源码').first);
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 300));
        expect(find.textContaining('"延迟"'), findsOneWidget);

        await tester.tap(find.text('自动换行'));
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 300));

        await tester.tap(find.text('复制').last);
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 300));
        expect(copiedText, 'print("hello world")');
        expect(tester.takeException(), isNull);
      },
    );

    testWidgets(
      'AgentMarkdownView renders rich fenced blocks, prose soft-wrap, and GitHub alerts',
      (tester) async {
        const markdown = '''
> [!TIP]
> 保持核心链路稳定

```dontskb-metrics
{"title":"状态概览","items":[{"label":"延迟","value":"92ms","delta":"-18%","trend":"down"}]}
```

```dontskb-chart
{"type":"bar","title":"周趋势","data":[{"label":"周一","value":12},{"label":"周二","value":19}]}
```

```dontskb-timeline
{"title":"推进节奏","items":[{"time":"Day 1","title":"完成联调","status":"done"}]}
```

```dontskb-tabs
{"title":"方案对照","tabs":[{"label":"方案 A","summary":"零迁移开销"},{"label":"方案 B","body":"备用路径"}]}
```

```text
这是一段较长的纯文本说明，应当默认开启自动换行并可切换开关。
```
''';

        await tester.pumpWidget(
          _wrapWithTheme(const AgentMarkdownView(data: markdown)),
        );
        await tester.pumpAndSettle();

        expect(find.text('建议'), findsOneWidget);
        expect(find.text('保持核心链路稳定'), findsOneWidget);
        expect(find.text('状态概览'), findsOneWidget);
        expect(find.text('92ms'), findsOneWidget);
        expect(find.text('周趋势'), findsOneWidget);
        expect(find.text('完成联调'), findsOneWidget);
        expect(find.text('零迁移开销'), findsOneWidget);
        expect(find.text('text'), findsOneWidget);
        expect(find.text('自动换行'), findsOneWidget);

        await tester.tap(find.text('源码').first);
        await tester.pumpAndSettle();
        expect(find.textContaining('"状态概览"'), findsOneWidget);
        expect(tester.takeException(), isNull);
      },
    );

    testWidgets(
      'AgentMarkdownView renders Mermaid diagrams, zoom dialog, streaming state, and fallback',
      (tester) async {
        final pngBytes = Uint8List.fromList(<int>[
          0x89,
          0x50,
          0x4E,
          0x47,
          0x0D,
          0x0A,
          0x1A,
          0x0A,
          0x00,
          0x00,
          0x00,
          0x0D,
          0x49,
          0x48,
          0x44,
          0x52,
          0x00,
          0x00,
          0x00,
          0x01,
          0x00,
          0x00,
          0x00,
          0x01,
          0x08,
          0x06,
          0x00,
          0x00,
          0x00,
          0x1F,
          0x15,
          0xC4,
          0x89,
          0x00,
          0x00,
          0x00,
          0x0A,
          0x49,
          0x44,
          0x41,
          0x54,
          0x78,
          0x9C,
          0x63,
          0x00,
          0x01,
          0x00,
          0x00,
          0x05,
          0x00,
          0x01,
          0x0D,
          0x0A,
          0x2D,
          0xB4,
          0x00,
          0x00,
          0x00,
          0x00,
          0x49,
          0x45,
          0x4E,
          0x44,
          0xAE,
          0x42,
          0x60,
          0x82,
        ]);
        var renderCalls = 0;
        MermaidDiagramService.clearCache();
        MermaidDiagramService.renderOverride = (source, theme, dpr) async {
          renderCalls++;
          if (source.contains('FAIL_MERMAID')) return null;
          return MermaidRenderResult(bytes: pngBytes, width: 200, height: 120);
        };
        addTearDown(() {
          MermaidDiagramService.renderOverride = null;
          MermaidDiagramService.clearCache();
        });

        await tester.pumpWidget(
          _wrapWithTheme(
            const AgentMarkdownView(
              data: '```mermaid\nflowchart TD\n  A[需求] --> B[投放]\n```',
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(renderCalls, 1);
        expect(find.text('Mermaid 图表'), findsOneWidget);
        expect(find.byType(Image), findsOneWidget);
        expect(find.text('点击放大'), findsOneWidget);

        await tester.tap(find.byType(Image));
        await tester.pumpAndSettle();
        expect(find.byType(InteractiveViewer), findsOneWidget);

        await tester.tap(find.byTooltip('关闭'));
        await tester.pumpAndSettle();
        expect(find.byType(InteractiveViewer), findsNothing);

        await tester.tap(find.text('源码'));
        await tester.pumpAndSettle();
        expect(find.textContaining('flowchart TD'), findsOneWidget);

        // Streaming incomplete block should not invoke renderer.
        await tester.pumpWidget(
          _wrapWithTheme(
            const AgentRichCodeBlock(
              language: 'mermaid',
              code: 'flowchart TD\n  A --> B',
              closed: false,
              streaming: true,
            ),
          ),
        );
        await tester.pump();
        expect(renderCalls, 1);
        expect(find.text('正在生成 Mermaid 图表…'), findsOneWidget);

        // Failed render falls back cleanly to selectable source.
        await tester.pumpWidget(
          _wrapWithTheme(
            const AgentRichCodeBlock(
              language: 'mermaid',
              code: 'flowchart TD\n  FAIL_MERMAID',
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(find.text('Mermaid 图表暂不可渲染，已显示源码'), findsOneWidget);
        expect(find.textContaining('FAIL_MERMAID'), findsOneWidget);
        expect(tester.takeException(), isNull);
      },
    );

    testWidgets(
      'renders native dontskb-mindmap with interactive notes, folding, streaming, and strict error fallback',
      (tester) async {
        const outline =
            '# 技术复盘\n'
            '## 背景\n'
            '- 线上现象\n'
            '  > 放监控截图与受影响接口\n'
            '## 改进';

        // Deterministic branch balancing parity with TS
        expect(
          [0, 1, 2].map((i) => mindMapBranchSide(RichMindMapLayout.both, i, 3)),
          [RichMindMapSide.right, RichMindMapSide.right, RichMindMapSide.left],
        );

        // Streaming incomplete tail tolerates partial line
        final streamingParsed = parseRichBlock(
          'dontskb-mindmap',
          '# 技术复盘\n## 背景\n- ',
          streaming: true,
        );
        expect(streamingParsed, isA<RichBlockParsedMindMap>());
        expect((streamingParsed as RichBlockParsedMindMap).data.nodeCount, 2);

        // Non-streaming rejects unrecognized plain text with 1-based line number
        final badParsed = parseRichBlock(
          'dontskb-mindmap',
          '# 技术复盘\n漏掉符号的普通行',
        );
        expect(badParsed, isA<RichBlockParseFailure>());
        expect((badParsed as RichBlockParseFailure).error, contains('第 2 行'));

        await tester.pumpWidget(
          _wrapWithTheme(
            const AgentRichCodeBlock(language: 'dontskb-mindmap', code: outline),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('思维导图'), findsOneWidget);
        expect(find.text('技术复盘'), findsOneWidget);
        expect(find.text('线上现象'), findsOneWidget);

        // Tapping node with note opens bottom read-only note bar
        await tester.tap(find.text('线上现象'));
        await tester.pumpAndSettle();
        expect(find.text('放监控截图与受影响接口'), findsOneWidget);

        await tester.tap(find.byTooltip('关闭备注'));
        await tester.pumpAndSettle();
        expect(find.text('放监控截图与受影响接口'), findsNothing);

        // Tapping fullscreen opens dialog
        await tester.tap(find.byTooltip('全屏查看思维导图'));
        await tester.pumpAndSettle();
        expect(find.text('完成'), findsOneWidget);
        await tester.tap(find.text('完成'));
        await tester.pumpAndSettle();

        expect(tester.takeException(), isNull);
      },
    );
  });
}
