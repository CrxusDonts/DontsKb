import 'dart:convert';
import 'dart:io';

import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/platform/editor_messages.g.dart';
import 'package:dontskb_client/platform/editor_view.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

class _RecordingEditorHostApi extends EditorPlatformApi {
  final sent = <({int viewId, Map<String, dynamic> message})>[];

  @override
  Future<void> send(int viewId, String json) async {
    sent.add((
      viewId: viewId,
      message: Map<String, dynamic>.from(jsonDecode(json) as Map),
    ));
  }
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
}
