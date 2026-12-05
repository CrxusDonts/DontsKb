import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/features/agent/agent_context_meter.dart';
import 'package:dontskb_client/features/agent/agent_protocol.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

Widget _wrapDesktop(Widget child) => buildWorkspaceShadApp(
  themeMode: ThemeMode.light,
  appBuilder: (_) => MaterialApp(
    theme: workspaceTheme(Brightness.light),
    home: Scaffold(
      body: Align(
        alignment: Alignment.bottomRight,
        child: Padding(padding: const EdgeInsets.all(24), child: child),
      ),
    ),
  ),
);

Map<String, dynamic> _usageMap({
  int usedTokens = 142000,
  int meterMaxTokens = 1000000,
  int hardWindowTokens = 1000000,
  int triggerTokens = 826000,
  bool canCompact = true,
  String? compactDisabledReason,
  Map<String, dynamic>? promptCache,
}) => {
  'usedTokens': usedTokens,
  'meterMaxTokens': meterMaxTokens,
  'hardWindowTokens': hardWindowTokens,
  'triggerTokens': triggerTokens,
  'reservedOutputTokens': 16384,
  'windowSource': 'inferred',
  'estimationMode': 'exact',
  'modelName': 'gemini-4-neon',
  'historyTurns': 8,
  'historyOmitted': 0,
  'compactableTurns': 8,
  'canCompact': canCompact,
  'compactDisabledReason': compactDisabledReason,
  'breakdown': {
    'systemAndTools': 2800,
    'compactionSummary': 1400,
    'history': 128400,
    'workingSet': 10800,
    'currentTask': 0,
  },
  'lastCompaction': null,
  'promptCache': ?promptCache,
};

void main() {
  group('AgentContextMeter lean read-only telemetry & screenshot bug fixes', () {
    testWidgets(
      'enforces TextAlign.start, silences trigger Tooltip while open, aligns anchor bottomRight/topRight, removes inline form/yellow button, and avoids BackdropFilter',
      (tester) async {
        KbMotion.disableContinuousAnimations = true;
        addTearDown(() => KbMotion.disableContinuousAnimations = false);
        tester.view.devicePixelRatio = 1;
        tester.view.physicalSize = const Size(1280, 900);
        addTearDown(tester.view.resetDevicePixelRatio);
        addTearDown(tester.view.resetPhysicalSize);

        var prefillCalls = 0;
        final snapshot = AgentSnapshot(
          {'id': 'conv-1', 'title': '遥测会话'},
          const [
            {
              'id': 't-1',
              'status': 'completed',
              'modelRequests': 42,
              'toolCalls': 14,
              'activeMillis': 342000,
            },
          ],
          1,
          contextUsage: _usageMap(
            promptCache: {
              'inputTokens': 528000,
              'cachedTokens': 412000,
              'settledRequests': 4,
              'latestInputTokens': 100000,
              'latestCachedTokens': 84000,
            },
          ),
        );

        await tester.pumpWidget(
          _wrapDesktop(
            AgentContextMeter(
              snapshot: snapshot,
              onPrefillCompact: () => prefillCalls++,
            ),
          ),
        );
        await tester.pumpAndSettle();

        // Trigger Tooltip has descriptive message before opening.
        final triggerTooltipFinder = find.ancestor(
          of: find.byKey(const ValueKey('agent-context-meter-button')),
          matching: find.byType(Tooltip),
        );
        expect(
          tester.widget<Tooltip>(triggerTooltipFinder).message,
          '上下文窗口 · 14%',
        );

        // Open popover.
        await tester.tap(
          find.byKey(const ValueKey('agent-context-meter-button')),
        );
        await tester.pumpAndSettle();

        // Bug 2 fix: trigger Tooltip MUST be silent ('') while popover is open.
        expect(tester.widget<Tooltip>(triggerTooltipFinder).message, isEmpty);

        // Surface uses blur-free KbGlassPanel.reading with ZERO BackdropFilter (#87),
        // floats strictly ABOVE the trigger with an 8px gap, and right-aligns with trigger.
        final surfaceFinder = find.byKey(
          const ValueKey('agent-context-meter-surface'),
        );
        expect(surfaceFinder, findsOneWidget);
        expect(tester.widget<KbGlassPanel>(surfaceFinder).enableBlur, isFalse);
        expect(find.byType(BackdropFilter), findsNothing);
        final triggerRect = tester.getRect(
          find.byKey(const ValueKey('agent-context-meter-button')),
        );
        final popoverRect = tester.getRect(surfaceFinder);
        expect(popoverRect.bottom, closeTo(triggerRect.top - 8, 1.5));
        expect(popoverRect.right, closeTo(triggerRect.right, 1.5));

        // Zero inline compaction form or yellow ShadButton.
        expect(find.text('保留重点（可选）'), findsNothing);
        expect(
          find.byKey(const ValueKey('agent-compaction-instruction-input')),
          findsNothing,
        );
        expect(
          find.byKey(const ValueKey('agent-compaction-confirm-button')),
          findsNothing,
        );
        expect(find.byType(TextField), findsNothing);
        expect(find.byType(ShadButton), findsNothing);

        // Bug 1 fix: DefaultTextStyle.textAlign inside panel MUST be TextAlign.start,
        // and explicit textAlign is set on left labels & right numbers.
        final subtitleFinder = find.byKey(
          const ValueKey('agent-context-window-subtitle'),
        );
        expect(subtitleFinder, findsOneWidget);
        final subtitleContext = tester.element(subtitleFinder);
        expect(DefaultTextStyle.of(subtitleContext).textAlign, TextAlign.start);
        expect(tester.widget<Text>(subtitleFinder).textAlign, TextAlign.start);
        expect(
          tester.widget<Text>(find.text('系统与工具')).textAlign,
          TextAlign.start,
        );
        expect(tester.widget<Text>(find.text('2.8k')).textAlign, TextAlign.end);
        expect(
          tester
              .widget<Text>(
                find.byKey(const ValueKey('agent-session-usage-footer')),
              )
              .textAlign,
          TextAlign.start,
        );

        // Ghost footer row invokes onPrefillCompact and closes popover.
        final shortcut = find.byKey(
          const ValueKey('agent-context-meter-compact-shortcut'),
        );
        expect(shortcut, findsOneWidget);
        expect(find.text('输入 /compact 压缩较早上下文'), findsOneWidget);
        await tester.tap(shortcut);
        await tester.pumpAndSettle();
        expect(prefillCalls, 1);
        expect(surfaceFinder, findsNothing);
        // Trigger Tooltip restores once popover is closed.
        expect(
          tester.widget<Tooltip>(triggerTooltipFinder).message,
          '上下文窗口 · 14%',
        );
      },
    );

    testWidgets(
      'renders honest 3-state promptCache: omitted, hit (>=50% green & <50% neutral), and silent 0% miss',
      (tester) async {
        KbMotion.disableContinuousAnimations = true;
        addTearDown(() => KbMotion.disableContinuousAnimations = false);
        tester.view.devicePixelRatio = 1;
        tester.view.physicalSize = const Size(1280, 900);
        addTearDown(tester.view.resetDevicePixelRatio);
        addTearDown(tester.view.resetPhysicalSize);

        Future<void> pumpWithCache(Map<String, dynamic>? cache) async {
          final snap = AgentSnapshot(
            {'id': 'conv-1', 'title': '缓存测试'},
            const [],
            1,
            contextUsage: _usageMap(promptCache: cache),
          );
          await tester.pumpWidget(
            _wrapDesktop(
              AgentContextMeter(snapshot: snap, onPrefillCompact: () {}),
            ),
          );
          await tester.pumpAndSettle();
          await tester.tap(
            find.byKey(const ValueKey('agent-context-meter-button')),
          );
          await tester.pumpAndSettle();
        }

        // State 1: promptCache absent -> completely omitted.
        await pumpWithCache(null);
        expect(
          find.byKey(const ValueKey('agent-prompt-cache-section')),
          findsNothing,
        );
        expect(find.text('缓存命中率'), findsNothing);
        await tester.tap(
          find.byKey(const ValueKey('agent-context-meter-button')),
        );
        await tester.pumpAndSettle();

        // State 2a: high hit rate (>= 50%) -> green kb.success + bar + latest rate.
        await pumpWithCache({
          'inputTokens': 528000,
          'cachedTokens': 412000,
          'settledRequests': 4,
          'latestInputTokens': 100000,
          'latestCachedTokens': 84000,
        });
        final kb = tester.element(find.byType(AgentContextMeter)).kb;
        final rateText = tester.widget<Text>(
          find.byKey(const ValueKey('agent-prompt-cache-rate')),
        );
        expect(rateText.data, '78%');
        expect(rateText.style?.color, kb.success);
        expect(
          find.byKey(const ValueKey('agent-prompt-cache-bar')),
          findsOneWidget,
        );
        expect(find.text('本会话已命中 412k / 528k 输入（最近 84%）'), findsOneWidget);
        await tester.tap(
          find.byKey(const ValueKey('agent-context-meter-button')),
        );
        await tester.pumpAndSettle();

        // State 2b: low hit rate (1%-49%) -> neutral kb.ink + bar, single request omits latest.
        await pumpWithCache({
          'inputTokens': 100000,
          'cachedTokens': 25000,
          'settledRequests': 1,
          'latestInputTokens': 100000,
          'latestCachedTokens': 25000,
        });
        final lowRate = tester.widget<Text>(
          find.byKey(const ValueKey('agent-prompt-cache-rate')),
        );
        expect(lowRate.data, '25%');
        expect(lowRate.style?.color, kb.ink);
        expect(find.text('本会话已命中 25k / 100k 输入'), findsOneWidget);
        await tester.tap(
          find.byKey(const ValueKey('agent-context-meter-button')),
        );
        await tester.pumpAndSettle();

        // State 3: 0% silent miss (cachedTokens == 0, settledRequests >= 1) -> ink2, no bar, never red.
        await pumpWithCache({
          'inputTokens': 12400,
          'cachedTokens': 0,
          'settledRequests': 1,
          'latestInputTokens': 12400,
          'latestCachedTokens': 0,
        });
        final missRate = tester.widget<Text>(
          find.byKey(const ValueKey('agent-prompt-cache-rate')),
        );
        expect(missRate.data, '0% · 未命中');
        expect(missRate.style?.color, kb.ink2);
        expect(missRate.style?.color, isNot(kb.danger));
        expect(
          find.byKey(const ValueKey('agent-prompt-cache-bar')),
          findsNothing,
        );
        expect(find.text('本会话已统计 12.4k 输入 · 尚无缓存命中'), findsOneWidget);
      },
    );
  });
}
