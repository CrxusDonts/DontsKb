import 'package:dontskb_client/app/workspace_navigation.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

Widget _motionTestApp(Widget home, {bool disableAnimations = false}) {
  return buildWorkspaceShadApp(
    themeMode: ThemeMode.light,
    appBuilder: (_) => MaterialApp(
      theme: workspaceTheme(Brightness.light),
      builder: (context, child) => MediaQuery(
        data: MediaQuery.of(context)
            .copyWith(disableAnimations: disableAnimations),
        child: ShadToaster(child: child!),
      ),
      home: Scaffold(body: Center(child: home)),
    ),
  );
}

class _StatefulCounter extends StatefulWidget {
  const _StatefulCounter({super.key, required this.label});

  final String label;

  @override
  State<_StatefulCounter> createState() => _StatefulCounterState();
}

class _StatefulCounterState extends State<_StatefulCounter> {
  int _count = 0;

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Text('${widget.label}:$_count'),
        TextButton(
          onPressed: () => setState(() => _count++),
          child: Text('inc-${widget.label}'),
        ),
      ],
    );
  }
}

void main() {
  testWidgets(
    'KbSegmentedControl sliding capsule thumb glides across variable-width labels and settles',
    (tester) async {
      var selected = '7d';
      late StateSetter setHostState;

      await tester.pumpWidget(
        _motionTestApp(
          StatefulBuilder(
            builder: (context, setState) {
              setHostState = setState;
              return KbSegmentedControl<String>(
                value: selected,
                options: const [
                  KbSegmentedOption(
                    key: ValueKey('seg-7d'),
                    value: '7d',
                    label: '7 天',
                  ),
                  KbSegmentedOption(
                    key: ValueKey('seg-30d'),
                    value: '30d',
                    label: '最近三十天活动',
                  ),
                  KbSegmentedOption(
                    key: ValueKey('seg-all'),
                    value: 'all',
                    label: '全部',
                  ),
                ],
                onChanged: (next) => setState(() => selected = next),
              );
            },
          ),
        ),
      );
      await tester.pumpAndSettle();

      final thumbFinder = find.byKey(const ValueKey('kb-segmented-thumb'));
      final startRect = tester.getRect(thumbFinder);
      final firstItemRect = tester.getRect(
        find.byKey(const ValueKey('seg-7d')),
      );
      final secondItemRect = tester.getRect(
        find.byKey(const ValueKey('seg-30d')),
      );
      expect(startRect.left, closeTo(firstItemRect.left, 0.5));
      expect(startRect.width, closeTo(firstItemRect.width, 0.5));

      setHostState(() => selected = '30d');
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 90));

      final midRect = tester.getRect(thumbFinder);
      expect(midRect.left, greaterThan(startRect.left));
      expect(midRect.left, lessThan(secondItemRect.left));

      await tester.pumpAndSettle();
      final endRect = tester.getRect(thumbFinder);
      expect(endRect.left, closeTo(secondItemRect.left, 0.5));
      expect(endRect.width, closeTo(secondItemRect.width, 0.5));
    },
  );

  testWidgets('KbSegmentedControl jumps immediately under disableAnimations', (
    tester,
  ) async {
    var selected = 'a';
    late StateSetter setHostState;

    await tester.pumpWidget(
      _motionTestApp(
        disableAnimations: true,
        StatefulBuilder(
          builder: (context, setState) {
            setHostState = setState;
            return KbSegmentedControl<String>(
              value: selected,
              options: const [
                KbSegmentedOption(
                  key: ValueKey('seg-a'),
                  value: 'a',
                  label: '瀑布流',
                ),
                KbSegmentedOption(
                  key: ValueKey('seg-b'),
                  value: 'b',
                  label: '时间流视图',
                ),
              ],
              onChanged: (next) => setState(() => selected = next),
            );
          },
        ),
      ),
    );
    await tester.pumpAndSettle();

    final targetRect = tester.getRect(find.byKey(const ValueKey('seg-b')));
    setHostState(() => selected = 'b');
    await tester.pump();

    final immediateRect = tester.getRect(
      find.byKey(const ValueKey('kb-segmented-thumb')),
    );
    expect(immediateRect.left, closeTo(targetRect.left, 0.5));
    expect(immediateRect.width, closeTo(targetRect.width, 0.5));
  });

  testWidgets(
    'KbViewTransition animates when enabled and omits FadeTransition/Transform when disabled',
    (tester) async {
      var destination = 'home';
      var enabled = true;
      late StateSetter setHostState;

      await tester.pumpWidget(
        _motionTestApp(
          StatefulBuilder(
            builder: (context, setState) {
              setHostState = setState;
              return KbViewTransition(
                destination: destination,
                enabled: enabled,
                child: const _StatefulCounter(
                  key: ValueKey('view-child'),
                  label: 'v',
                ),
              );
            },
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.text('inc-v'));
      await tester.pump();
      expect(find.text('v:1'), findsOneWidget);

      setHostState(() => destination = 'all');
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 60));

      final transitionFinder = find.byType(KbViewTransition);
      expect(
        find.descendant(
          of: transitionFinder,
          matching: find.byType(FadeTransition),
        ),
        findsOneWidget,
      );

      await tester.pumpAndSettle();
      // Settled view unwraps FadeTransition and preserves child state.
      expect(
        find.descendant(
          of: transitionFinder,
          matching: find.byType(FadeTransition),
        ),
        findsNothing,
      );
      expect(find.text('v:1'), findsOneWidget);

      // Disabling transition bypasses FadeTransition/Transform even on switch.
      setHostState(() {
        enabled = false;
        destination = 'doc-1';
      });
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 60));
      expect(
        find.descendant(
          of: transitionFinder,
          matching: find.byType(FadeTransition),
        ),
        findsNothing,
      );
      expect(
        find.descendant(of: transitionFinder, matching: find.byType(Transform)),
        findsNothing,
      );
      expect(find.text('v:1'), findsOneWidget);
    },
  );

  testWidgets(
    'KbAnimatedIndexedStack preserves child State and skips animation on unanimatedIndices',
    (tester) async {
      var index = 0;
      late StateSetter setHostState;

      await tester.pumpWidget(
        _motionTestApp(
          StatefulBuilder(
            builder: (context, setState) {
              setHostState = setState;
              return KbAnimatedIndexedStack(
                index: index,
                unanimatedIndices: const <int>{1},
                children: const [
                  _StatefulCounter(key: ValueKey('tab-0'), label: 't0'),
                  _StatefulCounter(key: ValueKey('tab-1'), label: 't1'),
                  _StatefulCounter(key: ValueKey('tab-2'), label: 't2'),
                ],
              );
            },
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.text('inc-t0'));
      await tester.pump();
      expect(find.text('t0:1'), findsOneWidget);

      final stackFinder = find.byType(KbAnimatedIndexedStack);
      // Unanimated slot 1 must NEVER be wrapped in FadeTransition or Transform
      // inside KbAnimatedIndexedStack.
      setHostState(() => index = 1);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));
      final tab1Element = tester.element(find.byKey(const ValueKey('tab-1')));
      final stackElement = tester.element(stackFinder);
      final tab1Ancestors = <Type>[];
      tab1Element.visitAncestorElements((ancestor) {
        if (ancestor == stackElement) return false;
        tab1Ancestors.add(ancestor.widget.runtimeType);
        return true;
      });
      expect(tab1Ancestors, isNot(contains(FadeTransition)));
      expect(tab1Ancestors, isNot(contains(Transform)));
      await tester.tap(find.text('inc-t1'));
      await tester.pumpAndSettle();
      expect(find.text('t1:1'), findsOneWidget);

      // Animated slot 2 animates via FadeTransition + Transform and settles cleanly.
      setHostState(() => index = 2);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));
      final tab2Element = tester.element(find.byKey(const ValueKey('tab-2')));
      final tab2Ancestors = <Type>[];
      tab2Element.visitAncestorElements((ancestor) {
        if (ancestor == stackElement) return false;
        tab2Ancestors.add(ancestor.widget.runtimeType);
        return true;
      });
      expect(tab2Ancestors, contains(FadeTransition));
      expect(tab2Ancestors, contains(Transform));
      await tester.pumpAndSettle();

      // Returning to tab 0 preserves its incremented counter state.
      setHostState(() => index = 0);
      await tester.pumpAndSettle();
      expect(find.text('t0:1'), findsOneWidget);
    },
  );

  testWidgets(
    'KbAnimatedIndexedStack with sizeToActive sizes strictly to active tab',
    (tester) async {
      var index = 0;
      late StateSetter setHostState;

      await tester.pumpWidget(
        _motionTestApp(
          StatefulBuilder(
            builder: (context, setState) {
              setHostState = setState;
              return KbAnimatedIndexedStack(
                key: const ValueKey('sized-stack'),
                index: index,
                sizeToActive: true,
                children: const [
                  SizedBox(width: 200, height: 60),
                  SizedBox(width: 200, height: 220),
                ],
              );
            },
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(
        tester.getSize(find.byKey(const ValueKey('sized-stack'))).height,
        closeTo(60, 0.5),
      );

      setHostState(() => index = 1);
      await tester.pumpAndSettle();
      expect(
        tester.getSize(find.byKey(const ValueKey('sized-stack'))).height,
        closeTo(220, 0.5),
      );
    },
  );

  testWidgets(
    'KbAnimatedDisclosure expands, collapses, unmounts child on settle, and respects disableAnimations',
    (tester) async {
      var expanded = false;
      late StateSetter setHostState;

      await tester.pumpWidget(
        _motionTestApp(
          StatefulBuilder(
            builder: (context, setState) {
              setHostState = setState;
              return SizedBox(
                width: 240,
                child: KbAnimatedDisclosure(
                  key: const ValueKey('disclosure'),
                  expanded: expanded,
                  child: expanded
                      ? const SizedBox(
                          key: ValueKey('disclosure-body'),
                          height: 100,
                          child: Text('展开详情内容'),
                        )
                      : null,
                ),
              );
            },
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('disclosure-body')), findsNothing);
      expect(
        tester.getSize(find.byKey(const ValueKey('disclosure'))).height,
        0.0,
      );

      setHostState(() => expanded = true);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 70));
      final midHeight = tester
          .getSize(find.byKey(const ValueKey('disclosure')))
          .height;
      expect(midHeight, greaterThan(0));
      expect(midHeight, lessThan(100));

      await tester.pumpAndSettle();
      expect(find.text('展开详情内容'), findsOneWidget);
      expect(
        tester.getSize(find.byKey(const ValueKey('disclosure'))).height,
        closeTo(100, 0.5),
      );

      setHostState(() => expanded = false);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 70));
      final closingHeight = tester
          .getSize(find.byKey(const ValueKey('disclosure')))
          .height;
      expect(closingHeight, greaterThan(0));
      expect(closingHeight, lessThan(100));

      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('disclosure-body')), findsNothing);
      expect(
        tester.getSize(find.byKey(const ValueKey('disclosure'))).height,
        0.0,
      );
    },
  );

  testWidgets(
    'KbAnimatedDisclosure jumps immediately under disableAnimations',
    (tester) async {
      var expanded = false;
      late StateSetter setHostState;

      await tester.pumpWidget(
        _motionTestApp(
          disableAnimations: true,
          StatefulBuilder(
            builder: (context, setState) {
              setHostState = setState;
              return SizedBox(
                width: 240,
                child: KbAnimatedDisclosure(
                  key: const ValueKey('disclosure-reduced'),
                  expanded: expanded,
                  child: expanded
                      ? const SizedBox(height: 80, child: Text('立即展开'))
                      : null,
                ),
              );
            },
          ),
        ),
      );
      await tester.pump();
      expect(
        tester.getSize(find.byKey(const ValueKey('disclosure-reduced'))).height,
        0.0,
      );

      setHostState(() => expanded = true);
      await tester.pump();
      expect(
        tester.getSize(find.byKey(const ValueKey('disclosure-reduced'))).height,
        closeTo(80, 0.5),
      );

      setHostState(() => expanded = false);
      await tester.pump();
      expect(find.text('立即展开'), findsNothing);
      expect(
        tester.getSize(find.byKey(const ValueKey('disclosure-reduced'))).height,
        0.0,
      );
    },
  );

  testWidgets(
    'WorkspaceMobileBottomNav sliding pill indicator glides smoothly across tabs',
    (tester) async {
      var currentPath = '/documents';
      late StateSetter setHostState;

      await tester.pumpWidget(
        _motionTestApp(
          SizedBox(
            width: 390,
            child: StatefulBuilder(
              builder: (context, setState) {
                setHostState = setState;
                return WorkspaceMobileBottomNav(
                  currentPath: currentPath,
                  enableBlur: false,
                  onSelect: (route) => setState(() => currentPath = route),
                  onSearch: () {},
                );
              },
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final pillFinder = find.byKey(const ValueKey('mobile-nav-active-pill'));
      final homeTabRect = tester.getRect(
        find.byKey(const ValueKey('mobile-nav-documents')),
      );
      final agentTabRect = tester.getRect(
        find.byKey(const ValueKey('mobile-nav-agent')),
      );
      expect(tester.getRect(pillFinder).left, closeTo(homeTabRect.left, 0.5));

      setHostState(() => currentPath = '/agent');
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 90));

      final midLeft = tester.getRect(pillFinder).left;
      expect(midLeft, greaterThan(homeTabRect.left));
      expect(midLeft, lessThan(agentTabRect.left));

      await tester.pumpAndSettle();
      expect(tester.getRect(pillFinder).left, closeTo(agentTabRect.left, 0.5));
    },
  );

  testWidgets('dialog settles in place when motion is reduced mid-entrance', (
    tester,
  ) async {
    final home = Builder(
      builder: (context) => TextButton(
        onPressed: () => showKbDialog<void>(
          context: context,
          builder: (_) => const Dialog(child: Text('内容')),
        ),
        child: const Text('打开'),
      ),
    );
    final content = find.text('内容');
    final fade = find.ancestor(
      of: content,
      matching: find.byType(FadeTransition),
    );
    double opacity() => tester.widget<FadeTransition>(fade).opacity.value;
    await tester.pumpWidget(_motionTestApp(home));
    await tester.tap(find.text('打开'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 35));
    final element = tester.element(content);
    expect(opacity(), inExclusiveRange(0, 1));
    await tester.pumpWidget(_motionTestApp(home, disableAnimations: true));
    expect(opacity(), 1);
    await tester.pumpWidget(_motionTestApp(home));
    expect(opacity(), 1);
    expect(tester.element(content), same(element));
    Navigator.of(element).pop();
    await tester.pumpAndSettle();
    expect(content, findsNothing);
  });

  testWidgets(
    'showKbDialog animates pure-Flutter dialogs, bypasses platform views, and settles cleanly',
    (tester) async {
      await tester.pumpWidget(
        _motionTestApp(
          Builder(
            builder: (context) => Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextButton(
                  onPressed: () => showKbDialog<void>(
                    context: context,
                    builder: (_) => const Dialog(
                      key: ValueKey('pure-dialog'),
                      child: Padding(
                        padding: EdgeInsets.all(16),
                        child: Text('普通弹窗'),
                      ),
                    ),
                  ),
                  child: const Text('打开普通弹窗'),
                ),
                TextButton(
                  onPressed: () => showKbDialog<void>(
                    context: context,
                    containsPlatformView: true,
                    builder: (_) => const Dialog(
                      key: ValueKey('platform-dialog'),
                      child: Padding(
                        padding: EdgeInsets.all(16),
                        child: Text('视图弹窗'),
                      ),
                    ),
                  ),
                  child: const Text('打开视图弹窗'),
                ),
                TextButton(
                  onPressed: () => showKbToast(context, '已保存更改'),
                  child: const Text('显示提示'),
                ),
              ],
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Pure-Flutter dialog animates via FadeTransition and settles cleanly.
      await tester.tap(find.text('打开普通弹窗'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 70));
      expect(
        find.ancestor(
          of: find.byKey(const ValueKey('pure-dialog')),
          matching: find.byType(FadeTransition),
        ),
        findsOneWidget,
      );
      await tester.pumpAndSettle();
      expect(find.text('普通弹窗'), findsOneWidget);

      Navigator.of(tester.element(find.text('普通弹窗'))).pop();
      await tester.pumpAndSettle();
      expect(find.text('普通弹窗'), findsNothing);

      // Platform-view dialog bypasses FadeTransition and Transform completely.
      await tester.tap(find.text('打开视图弹窗'));
      await tester.pump();
      expect(find.text('视图弹窗'), findsOneWidget);
      expect(
        find.ancestor(
          of: find.byKey(const ValueKey('platform-dialog')),
          matching: find.byType(FadeTransition),
        ),
        findsNothing,
      );
      expect(
        find.ancestor(
          of: find.byKey(const ValueKey('platform-dialog')),
          matching: find.byType(Transform),
        ),
        findsNothing,
      );
      Navigator.of(tester.element(find.text('视图弹窗'))).pop();
      await tester.pumpAndSettle();

      // Toast animates in and settles cleanly under pumpAndSettle().
      await tester.tap(find.text('显示提示'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 220));
      expect(find.text('已保存更改'), findsOneWidget);
      await tester.pumpAndSettle(const Duration(seconds: 4));
    },
  );
}
