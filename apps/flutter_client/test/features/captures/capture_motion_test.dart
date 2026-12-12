import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/captures/capture_detail_layout.dart';
import 'package:dontskb_client/features/captures/capture_images.dart';
import 'package:dontskb_client/features/captures/captures_screen.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

class _Api extends ApiClient {
  _Api() : super(origin: Uri.parse('https://example.test'));

  int count = 12;

  Map<String, dynamic> card(String id) => {
    'id': id,
    'revision': 1,
    'displayTitle': 'card $id',
    'rawText': 'body $id',
    'kind': 'note',
    'createdAt': '2026-12-12T02:30:00Z',
  };

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/captures') {
      return {
        'items': [for (var i = 0; i < count; i++) card('$i')],
      };
    }
    if (path.endsWith('/tags')) return {'items': []};
    return card(path.split('/').last);
  }
}

void main() {
  setUp(() => KbMotion.disableContinuousAnimations = true);
  tearDown(() => KbMotion.disableContinuousAnimations = false);
  final surface = find.byKey(const ValueKey('capture-detail-surface'));
  Finder card(int index) => find
      .descendant(
        of: find.byKey(ValueKey('capture-card-$index')),
        matching: find.byType(KbGlassPanel),
      )
      .first;

  Future<GlobalKey<CapturesScreenState>> mount(
    WidgetTester tester, {
    Size size = const Size(424, 622),
    bool mobile = true,
  }) async {
    tester.view.devicePixelRatio = 1.0;
    tester.view.physicalSize = size;
    addTearDown(tester.view.reset);
    final key = GlobalKey<CapturesScreenState>();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: CapturesScreen(
            key: key,
            api: _Api(),
            isMobile: mobile,
            onOpenDocument: (_) {},
            onOpenAgent: (_) {},
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    return key;
  }

  testWidgets('a scrolled card expands in place and reverses without jumping', (
    tester,
  ) async {
    final key = await mount(tester);
    final list = find.byKey(const PageStorageKey('capture-card-scroll'));
    await tester.drag(list, const Offset(0, -162));
    await tester.pumpAndSettle();
    final origin = tester.getRect(card(3));
    final radius = tester.widget<KbGlassPanel>(card(3)).radius!;
    await tester.tap(card(3));
    await tester.pump();
    expect(tester.getRect(surface), origin);
    expect(tester.widget<KbGlassPanel>(surface).radius, radius);
    await tester.pump(const Duration(milliseconds: 65));
    final middle = tester.getRect(surface);
    expect(middle.top, inExclusiveRange(0, origin.top));
    expect(middle.left, inExclusiveRange(0, origin.left));
    expect(middle.width, inExclusiveRange(origin.width, 424));
    expect(middle.height, inExclusiveRange(origin.height, 622));
    final progress = 1 - middle.left / origin.left;
    expect(
      tester.widget<KbGlassPanel>(surface).radius,
      closeTo(radius * (1 - progress), 0.01),
    );
    await key.currentState!.handleBack();
    await tester.pump();
    expect(tester.getRect(surface), middle);
    await tester.pump(const Duration(milliseconds: 30));
    expect(
      tester.getRect(surface).top,
      inExclusiveRange(middle.top, origin.top),
    );
    await tester.pumpAndSettle();
    expect(surface, findsNothing);
    expect(tester.getRect(card(3)), origin);
  });

  testWidgets(
    'double-column card covers the page in 400 ms and returns to its own column',
    (tester) async {
      await mount(tester, size: const Size(640, 810));
      final origin = tester.getRect(card(1));
      expect(origin.left, greaterThan(300));
      await tester.tap(card(1));
      await tester.pump();
      expect(tester.getRect(surface), origin);
      final header = find.text('返回收集箱');
      final liveHeader = tester.element(header);
      await tester.pump(const Duration(milliseconds: 280));
      expect(tester.getRect(surface).left, greaterThan(0));
      await tester.pump(const Duration(milliseconds: 120));
      expect(tester.getRect(surface), const Rect.fromLTWH(0, 0, 640, 810));
      expect(tester.widget<KbGlassPanel>(surface).radius, 0);
      expect(tester.element(header), same(liveHeader));
      await tester.tap(header);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 65));
      expect(tester.getRect(surface).left, inExclusiveRange(0, origin.left));
      await tester.pumpAndSettle();
      expect(tester.getRect(card(1)), origin);
      expect(surface, findsNothing);
    },
  );

  testWidgets('missing source cards fade at full size without a stale target', (
    tester,
  ) async {
    final key = await mount(tester);
    final state = key.currentState!;
    const page = Rect.fromLTWH(0, 0, 424, 622);
    await tester.tap(card(1));
    await tester.pumpAndSettle();
    (state.widget.api as _Api).count = 0;
    await state.load();
    await tester.pumpAndSettle();
    await state.handleBack();
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 40));
    expect(tester.getRect(surface), page);
    await tester.pumpAndSettle();
    expect(surface, findsNothing);
    await state.select('1');
    await tester.pump();
    expect(tester.getRect(surface), page);
    await tester.pumpAndSettle();
  });

  testWidgets('turns do not reset opacity or return to the previous card', (
    tester,
  ) async {
    final key = await mount(tester);
    await tester.tap(card(0));
    await tester.pumpAndSettle();
    final transition = find.byType(CaptureCardTransition);
    final fade = find
        .descendant(of: transition, matching: find.byType(FadeTransition))
        .first;
    double opacity() => tester.widget<FadeTransition>(fade).opacity.value;
    await key.currentState!.select('1');
    await tester.pump();
    expect(opacity(), inExclusiveRange(0.6, 1));
    await tester.pump(const Duration(milliseconds: 25));
    final partial = opacity();
    await key.currentState!.select('2');
    await tester.pump();
    expect(opacity(), partial);
    expect(find.widgetWithText(TextField, '添加追记'), findsOneWidget);
    await key.currentState!.handleBack();
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 25));
    expect(tester.getRect(surface), const Rect.fromLTWH(0, 0, 424, 622));
    await tester.pumpAndSettle();
    expect(surface, findsNothing);
  });

  testWidgets(
    'reduced motion settles an active flight and skips the next trip',
    (tester) async {
      await mount(tester);
      await tester.tap(card(1));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 30));
      expect(tester.getRect(surface).top, greaterThan(0));
      tester.binding.platformDispatcher.accessibilityFeaturesTestValue =
          const FakeAccessibilityFeatures(disableAnimations: true);
      addTearDown(
        tester.binding.platformDispatcher.clearAccessibilityFeaturesTestValue,
      );
      await tester.pump();
      expect(tester.getRect(surface), const Rect.fromLTWH(0, 0, 424, 622));
      await tester.tap(find.text('返回收集箱'));
      await tester.pump();
      expect(surface, findsNothing);
      await tester.tap(card(0));
      await tester.pump();
      expect(tester.getRect(surface), const Rect.fromLTWH(0, 0, 424, 622));
    },
  );

  testWidgets('changing motion keeps the active title and composition', (
    tester,
  ) async {
    await mount(tester);
    await tester.tap(card(0));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('编辑标题'));
    await tester.pump();
    final field = find.widgetWithText(TextField, '卡片标题');
    await tester.showKeyboard(field);
    const draft = TextEditingValue(
      text: '编辑',
      selection: TextSelection.collapsed(offset: 2),
      composing: TextRange(start: 0, end: 2),
    );
    tester.testTextInput.updateEditingValue(draft);
    final initial = tester.element(field);
    addTearDown(
      tester.binding.platformDispatcher.clearAccessibilityFeaturesTestValue,
    );
    for (final reduced in [true, false]) {
      tester.binding.platformDispatcher.accessibilityFeaturesTestValue =
          FakeAccessibilityFeatures(disableAnimations: reduced);
      await tester.pumpAndSettle();
      expect(tester.element(field), same(initial));
      final input = tester.widget<TextField>(field);
      expect(input.focusNode!.hasFocus, isTrue);
      expect(input.controller!.value, draft);
    }
  });

  testWidgets('image flies to the viewer, then back to its original preview', (
    tester,
  ) async {
    final bytes = base64Decode(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGM4ISL5HwAEkgH18UHs7wAAAABJRU5ErkJggg==',
    );
    const preview = Rect.fromLTWH(42, 113, 156, 104);
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Stack(
            children: [
              Positioned.fromRect(
                rect: preview,
                child: CaptureImageLink(
                  bytes: bytes,
                  label: 'preview',
                  asset: (id: 'asset', width: 900, height: 600),
                  child: Image.memory(bytes, fit: BoxFit.contain),
                ),
              ),
            ],
          ),
        ),
      ),
    );
    final image = find.byType(Image);
    final link = find.byType(CaptureImageLink);
    expect(tester.getRect(link), preview);
    await tester.tap(link);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 70));
    final outward = tester.getRect(image.last);
    expect(outward.width, greaterThan(preview.width));
    await tester.pumpAndSettle();
    final full = tester.getRect(image.last);
    expect(outward.width, lessThan(full.width));
    await tester.tap(find.byTooltip('关闭原图'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 70));
    final returning = tester.getRect(image.last);
    expect(returning.width, inExclusiveRange(preview.width, full.width));
    expect(returning.top, inExclusiveRange(full.top, preview.top));
    await tester.pumpAndSettle();
    expect(tester.getRect(image), preview);
    expect(find.byType(InteractiveViewer), findsNothing);

    await tester.tap(link);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 40));
    tester.binding.platformDispatcher.accessibilityFeaturesTestValue =
        const FakeAccessibilityFeatures(disableAnimations: true);
    addTearDown(
      tester.binding.platformDispatcher.clearAccessibilityFeaturesTestValue,
    );
    await tester.pump();
    await tester.pump();
    expect(tester.getRect(image.last), full);
    await tester.tap(find.byTooltip('关闭原图'));
    await tester.pump();
    await tester.pump();
    expect(find.byType(InteractiveViewer), findsNothing);
  });

  testWidgets('desktop masonry adopts its final width once in each direction', (
    tester,
  ) async {
    final key = await mount(tester, size: const Size(940, 760), mobile: false);
    double left(int index) => tester.getTopLeft(card(index)).dx;
    double width() => tester.getSize(card(0)).width;
    final initialWidth = width();
    expect(left(1), greaterThan(left(0)));
    await tester.tap(card(0));
    await tester.pump();
    final splitWidth = width();
    expect(splitWidth, isNot(initialWidth));
    for (final delay in [0, 20, 40, 80, 160]) {
      await tester.pump(Duration(milliseconds: delay));
      expect(left(1), left(0));
      expect(width(), splitWidth);
    }
    await key.currentState!.handleBack();
    await tester.pump();
    expect(width(), initialWidth);
    await tester.pump(const Duration(milliseconds: 45));
    expect(left(1), greaterThan(left(0)));
    expect(width(), initialWidth);
    await tester.pumpAndSettle();
    expect(width(), initialWidth);
  });
}
