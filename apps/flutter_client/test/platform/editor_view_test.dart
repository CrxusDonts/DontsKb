import 'dart:convert';
import 'dart:io';

import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/features/agent/agent_excerpt.dart';
import 'package:dontskb_client/platform/editor_messages.g.dart';
import 'package:dontskb_client/platform/editor_view.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

class _RecordingEditorHostApi extends EditorPlatformApi {
  final sent = <({int viewId, Map<String, dynamic> message})>[];
  final focusCalls =
      <({int viewId, String session, EditorFocusTarget target})>[];

  @override
  Future<void> send(int viewId, String json) async {
    sent.add((
      viewId: viewId,
      message: Map<String, dynamic>.from(jsonDecode(json) as Map),
    ));
  }

  @override
  Future<bool> focusEditor(
    int viewId,
    String session,
    EditorFocusTarget target,
  ) async {
    focusCalls.add((viewId: viewId, session: session, target: target));
    return true;
  }
}

class _FakeView extends StatefulWidget {
  const _FakeView({required this.allocateId, required this.onCreated});

  final int Function() allocateId;
  final void Function(int) onCreated;

  @override
  State<_FakeView> createState() => _FakeViewState();
}

class _FakeViewState extends State<_FakeView> {
  late final int _id = widget.allocateId();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) widget.onCreated(_id);
    });
  }

  @override
  Widget build(BuildContext context) =>
      SizedBox.expand(key: ValueKey('v-$_id'));
}

void main() {
  testWidgets(
    'opened message clears KbSkeleton overlay and settles ambient animations without parent rebuild',
    (tester) async {
      final messenger = tester.binding.defaultBinaryMessenger;
      int? createdViewId;
      messenger.setMockMethodCallHandler(SystemChannels.platform_views, (
        call,
      ) async {
        if (call.method == 'create') {
          createdViewId = (call.arguments as Map)['id'] as int;
        }
        return null;
      });
      final hostApi = _RecordingEditorHostApi();
      EditorView.testHostOverride = hostApi;
      EditorView.testPlatformViewBuilder = null;
      KbMotion.disableContinuousAnimations = false;
      addTearDown(() {
        EditorView.testHostOverride = null;
        EditorView.testPlatformViewBuilder = null;
        KbMotion.disableContinuousAnimations = false;
        messenger.setMockMethodCallHandler(SystemChannels.platform_views, null);
      });

      final controller = EditorController();
      Future<void> pumpEditor(String documentId) => tester.pumpWidget(
        MaterialApp(
          theme: workspaceTheme(Brightness.light),
          home: Scaffold(
            body: EditorView(
              documentId: documentId,
              content: const {'type': 'doc', 'content': <Object>[]},
              onChanged: (_) {},
              controller: controller,
              readOnly: true,
            ),
          ),
        ),
      );

      await pumpEditor('doc-1');
      await tester.pump();
      expect(createdViewId, isNotNull);

      final skeletonFinder = find.byType(KbSkeleton);
      final opacityFinder = find.descendant(
        of: find.byType(EditorView),
        matching: find.byType(AnimatedOpacity),
      );
      expect(tester.widget<KbSkeleton>(skeletonFinder).enabled, isTrue);
      expect(tester.widget<AnimatedOpacity>(opacityFinder).opacity, 1.0);

      // Drive ready -> open -> opened without triggering any parent rebuild.
      EditorView.dispatchTestMessage(createdViewId!, {
        'version': 1,
        'type': 'ready',
        'schema': kExpectedEditorSchemaVersion,
      });
      await tester.pump();

      final openPayload = hostApi.sent.lastWhere(
        (entry) => entry.message['type'] == 'open',
      );
      final session = openPayload.message['session'] as String;

      EditorView.dispatchTestMessage(createdViewId!, {
        'version': 1,
        'session': session,
        'type': 'opened',
        'content': const {'type': 'doc', 'content': <Object>[]},
      });

      // Would time out if setState were missing and KbSkeleton PulseEffect stayed active.
      await tester.pumpAndSettle();

      expect(controller.isOpen, isTrue);
      expect(tester.widget<KbSkeleton>(skeletonFinder).enabled, isFalse);
      expect(tester.widget<AnimatedOpacity>(opacityFinder).opacity, 0.0);

      // Switching documentId re-shows the skeleton until the new session opens.
      await pumpEditor('doc-2');
      await tester.pump();
      expect(tester.widget<KbSkeleton>(skeletonFinder).enabled, isTrue);
      expect(tester.widget<AnimatedOpacity>(opacityFinder).opacity, 1.0);

      final secondOpen = hostApi.sent.lastWhere(
        (entry) =>
            entry.message['type'] == 'open' &&
            entry.message['session'] != session,
      );
      EditorView.dispatchTestMessage(createdViewId!, {
        'version': 1,
        'session': secondOpen.message['session'],
        'type': 'opened',
        'content': const {'type': 'doc', 'content': <Object>[]},
      });

      await tester.pumpAndSettle();
      expect(controller.isOpen, isTrue);
      expect(tester.widget<KbSkeleton>(skeletonFinder).enabled, isFalse);
      expect(tester.widget<AnimatedOpacity>(opacityFinder).opacity, 0.0);
    },
    skip: !(Platform.isMacOS || Platform.isAndroid),
  );

  testWidgets(
    'rejects ready message with missing or mismatched schema version and shows recovery UI',
    (tester) async {
      final hostApi = _RecordingEditorHostApi();
      var nextId = 500;
      EditorView.testHostOverride = hostApi;
      EditorView.testPlatformViewBuilder = (context, widget, onCreated) =>
          _FakeView(allocateId: () => ++nextId, onCreated: onCreated);
      addTearDown(() {
        EditorView.testHostOverride = null;
        EditorView.testPlatformViewBuilder = null;
      });

      final availability = <bool>[];
      final controller = EditorController();
      await tester.pumpWidget(
        MaterialApp(
          theme: workspaceTheme(Brightness.light),
          home: Scaffold(
            body: EditorView(
              documentId: 'doc-schema',
              content: const {'type': 'doc', 'content': <Object>[]},
              onChanged: (_) {},
              onAvailabilityChanged: availability.add,
              controller: controller,
            ),
          ),
        ),
      );
      await tester.pump();

      EditorView.dispatchTestMessage(nextId, {
        'version': 1,
        'type': 'ready',
        'schema': kExpectedEditorSchemaVersion - 1,
      });
      await tester.pump();

      expect(
        hostApi.sent.where((entry) => entry.message['type'] == 'open'),
        isEmpty,
      );
      expect(controller.isOpen, isFalse);
      expect(availability, [false]);
      expect(find.textContaining('版本不匹配'), findsOneWidget);
      expect(find.text('重新加载'), findsOneWidget);
    },
  );

  testWidgets(
    'handles renderer_crashed and webview_unsupported errors, resets state, and reloads cleanly',
    (tester) async {
      final hostApi = _RecordingEditorHostApi();
      var nextId = 600;
      EditorView.testHostOverride = hostApi;
      EditorView.testPlatformViewBuilder = (context, widget, onCreated) =>
          _FakeView(allocateId: () => ++nextId, onCreated: onCreated);
      addTearDown(() {
        EditorView.testHostOverride = null;
        EditorView.testPlatformViewBuilder = null;
      });

      final availability = <bool>[];
      final composingEvents = <bool>[];
      final controller = EditorController();
      await tester.pumpWidget(
        MaterialApp(
          theme: workspaceTheme(Brightness.light),
          home: Scaffold(
            body: EditorView(
              documentId: 'doc-crash',
              content: const {'type': 'doc', 'content': <Object>[]},
              onChanged: (_) {},
              onAvailabilityChanged: availability.add,
              onComposingChanged: composingEvents.add,
              controller: controller,
            ),
          ),
        ),
      );
      await tester.pump();
      final firstViewId = nextId;

      EditorView.dispatchTestMessage(firstViewId, {
        'version': 1,
        'type': 'ready',
        'schema': kExpectedEditorSchemaVersion,
      });
      await tester.pump();
      final firstSession =
          hostApi.sent
                  .lastWhere((entry) => entry.message['type'] == 'open')
                  .message['session']
              as String;
      EditorView.dispatchTestMessage(firstViewId, {
        'version': 1,
        'type': 'opened',
        'session': firstSession,
        'content': const {'type': 'doc', 'content': <Object>[]},
      });
      EditorView.dispatchTestMessage(firstViewId, {
        'version': 1,
        'type': 'composing',
        'session': firstSession,
        'active': true,
      });
      await tester.pump();
      expect(controller.isOpen, isTrue);

      // Native host reports renderer crash without a session field.
      EditorView.dispatchTestMessage(firstViewId, {
        'version': 1,
        'type': 'error',
        'reason': 'renderer_crashed',
      });
      await tester.pump();

      expect(controller.isOpen, isFalse);
      expect(availability.last, isFalse);
      expect(composingEvents.last, isFalse);
      expect(find.textContaining('意外退出'), findsOneWidget);
      expect(find.text('重新加载'), findsOneWidget);

      // Clicking reload creates a fresh PlatformView and recovers.
      await tester.tap(find.text('重新加载'));
      await tester.pump();
      final secondViewId = nextId;
      expect(secondViewId, greaterThan(firstViewId));

      // Native host reports unsupported WebView version without session.
      EditorView.dispatchTestMessage(secondViewId, {
        'version': 1,
        'type': 'error',
        'reason': 'webview_unsupported',
      });
      await tester.pump();
      expect(find.textContaining('WebView 版本过低'), findsOneWidget);

      await tester.tap(find.text('重新加载'));
      await tester.pump();
      final thirdViewId = nextId;
      EditorView.dispatchTestMessage(thirdViewId, {
        'version': 1,
        'type': 'ready',
        'schema': kExpectedEditorSchemaVersion,
      });
      await tester.pump();
      final recoveredSession =
          hostApi.sent
                  .lastWhere((entry) => entry.message['type'] == 'open')
                  .message['session']
              as String;
      EditorView.dispatchTestMessage(thirdViewId, {
        'version': 1,
        'type': 'opened',
        'session': recoveredSession,
        'content': const {'type': 'doc', 'content': <Object>[]},
      });
      await tester.pump();
      expect(controller.isOpen, isTrue);
      expect(availability.last, isTrue);
    },
  );

  testWidgets(
    'requestDocumentSnapshot(freeze: true) resets frozen state and sends resume on 2s timeout',
    (tester) async {
      final hostApi = _RecordingEditorHostApi();
      var nextId = 700;
      EditorView.testHostOverride = hostApi;
      EditorView.testPlatformViewBuilder = (context, widget, onCreated) =>
          _FakeView(allocateId: () => ++nextId, onCreated: onCreated);
      addTearDown(() {
        EditorView.testHostOverride = null;
        EditorView.testPlatformViewBuilder = null;
      });

      final controller = EditorController();
      await tester.pumpWidget(
        MaterialApp(
          theme: workspaceTheme(Brightness.light),
          home: Scaffold(
            body: EditorView(
              documentId: 'doc-freeze',
              content: const {'type': 'doc', 'content': <Object>[]},
              onChanged: (_) {},
              controller: controller,
            ),
          ),
        ),
      );
      await tester.pump();
      final viewId = nextId;

      EditorView.dispatchTestMessage(viewId, {
        'version': 1,
        'type': 'ready',
        'schema': kExpectedEditorSchemaVersion,
      });
      await tester.pump();
      final session =
          hostApi.sent
                  .lastWhere((entry) => entry.message['type'] == 'open')
                  .message['session']
              as String;
      EditorView.dispatchTestMessage(viewId, {
        'version': 1,
        'type': 'opened',
        'session': session,
        'content': const {'type': 'doc', 'content': <Object>[]},
      });
      await tester.pump();

      final pendingSnapshot = controller.requestDocumentSnapshot(freeze: true);
      await tester.pump();
      // While frozen, focusBody must be rejected.
      expect(await controller.focusBody(), isFalse);

      // Advance fake clock past the 2s snapshot timeout without replying.
      await tester.pump(const Duration(seconds: 2, milliseconds: 50));
      expect(await pendingSnapshot, isNull);

      // Frozen state must be cleared and a resume command sent to the host.
      expect(
        hostApi.sent.any((entry) => entry.message['type'] == 'resume'),
        isTrue,
      );
      expect(await controller.focusBody(), isTrue);
      expect(hostApi.focusCalls, hasLength(1));

      // Agent answer insertion must also no longer be blocked by stale _frozen.
      final insertFuture = controller.insertAgentAnswer(
        '补充内容',
        AgentInsertMode.append,
        null,
      );
      await tester.pump();
      final insertRequest = hostApi.sent.lastWhere(
        (entry) => entry.message['type'] == 'insertAgentAnswer',
      );
      EditorView.dispatchTestMessage(viewId, {
        'version': 1,
        'type': 'agentAnswerInserted',
        'session': session,
        'requestId': insertRequest.message['requestId'],
        'result': 'inserted',
      });
      expect(await insertFuture, AgentInsertResult.inserted);
    },
  );
}
