// Shares Flutter Material primitives with widget tests.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_checkpoint.dart';
import 'package:dontskb_client/features/agent/agent_checkpoint_group.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

Map<String, dynamic> _autoEdit({
  required String id,
  required String docId,
  required int baseRevision,
  required int appliedRevision,
  required String updatedAt,
  String summary = '润色正文',
}) => <String, dynamic>{
  'id': id,
  'kind': 'document_edit',
  'targetId': docId,
  'baseRevision': baseRevision,
  'summary': summary,
  'digest': 'd-$id',
  'status': 'applied',
  'autoApproved': true,
  'updatedAt': updatedAt,
  'receipt': {
    'action': 'document_edit',
    'targetId': docId,
    'revision': appliedRevision,
    'operationId': 'op-$id',
  },
};

Widget _wrap(Widget child, {double width = 720}) => buildWorkspaceShadApp(
  themeMode: ThemeMode.light,
  appBuilder: (_) => MaterialApp(
    theme: workspaceTheme(Brightness.light),
    home: Scaffold(
      body: SingleChildScrollView(
        child: Align(
          alignment: Alignment.topCenter,
          child: SizedBox(width: width, child: child),
        ),
      ),
    ),
  ),
);

void main() {
  setUp(() => KbMotion.disableContinuousAnimations = true);
  tearDown(() => KbMotion.disableContinuousAnimations = false);

  test('groupAgentTaskProposals keeps single auto-edit ungrouped, groups >=2 consecutive auto-edits, and splits on non-qualifying proposals', () {
    final p1 = _autoEdit(
      id: 'p1',
      docId: 'doc-1',
      baseRevision: 1,
      appliedRevision: 2,
      updatedAt: '2026-12-05T08:21:00Z',
    );
    final pending = <String, dynamic>{
      'id': 'p-pending',
      'kind': 'document_edit',
      'status': 'pending',
      'targetId': 'doc-1',
      'baseRevision': 2,
    };
    final p2 = _autoEdit(
      id: 'p2',
      docId: 'doc-1',
      baseRevision: 2,
      appliedRevision: 3,
      updatedAt: '2026-12-05T08:22:00Z',
    );
    final p3 = _autoEdit(
      id: 'p3',
      docId: 'doc-2',
      baseRevision: 1,
      appliedRevision: 2,
      updatedAt: '2026-12-05T08:26:00Z',
    );
    final create = <String, dynamic>{
      'id': 'p-create',
      'kind': 'document_create',
      'status': 'applied',
      'autoApproved': true,
      'baseRevision': 0,
      'receipt': {
        'action': 'document_create',
        'targetId': 'doc-3',
        'revision': 1,
        'operationId': 'op-create',
      },
    };

    final segments = groupAgentTaskProposals([p1, pending, p2, p3, create]);
    expect(segments, hasLength(4));
    expect(segments[0], isA<AgentSingleProposalSegment>());
    expect((segments[0] as AgentSingleProposalSegment).proposal['id'], 'p1');
    expect(segments[1], isA<AgentSingleProposalSegment>());
    expect(
      (segments[1] as AgentSingleProposalSegment).proposal['id'],
      'p-pending',
    );
    expect(segments[2], isA<AgentCheckpointGroupSegment>());
    expect(
      (segments[2] as AgentCheckpointGroupSegment).proposals
          .map((p) => p['id'])
          .toList(),
      <String>['p2', 'p3'],
    );
    expect(segments[3], isA<AgentSingleProposalSegment>());
    expect(
      (segments[3] as AgentSingleProposalSegment).proposal['id'],
      'p-create',
    );
  });

  testWidgets(
    'AgentCheckpointGroup folds 5 consecutive auto-edits into 1 single-line capsule on 720px, inspects latest when collapsed, expands with independent restore + 较早修订 label, and handles 409 error',
    (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(720, 900);
      addTearDown(tester.view.reset);

      final proposals = [
        _autoEdit(
          id: 'p1',
          docId: 'doc-1',
          baseRevision: 1,
          appliedRevision: 2,
          updatedAt: '2026-12-05T08:21:00Z',
          summary: '调整引言',
        ),
        _autoEdit(
          id: 'p2',
          docId: 'doc-1',
          baseRevision: 2,
          appliedRevision: 3,
          updatedAt: '2026-12-05T08:22:00Z',
          summary: '补充代码示例',
        ),
        _autoEdit(
          id: 'p3',
          docId: 'doc-2',
          baseRevision: 1,
          appliedRevision: 2,
          updatedAt: '2026-12-05T08:23:00Z',
          summary: '校对术语',
        ),
        _autoEdit(
          id: 'p4',
          docId: 'doc-1',
          baseRevision: 3,
          appliedRevision: 4,
          updatedAt: '2026-12-05T08:24:00Z',
          summary: '精简结语',
        ),
        _autoEdit(
          id: 'p5',
          docId: 'doc-2',
          baseRevision: 2,
          appliedRevision: 3,
          updatedAt: '2026-12-05T08:26:00Z',
          summary: '润色收尾',
        ),
      ];

      final titles = <String, String>{'doc-1': '读懂 Pi AI', 'doc-2': '展开一次编码循环'};

      final inspectedIds = <String>[];
      final restoredCalls = <({String docId, int rev, int baseRev})>[];
      var conflictOnDoc1 = false;
      var restoredNotifications = 0;

      await tester.pumpWidget(
        _wrap(
          AgentCheckpointGroup(
            proposals: proposals,
            resolveTitle: (p) => titles[p['targetId']],
            restoreVersion: (docId, revision, baseRevision) async {
              restoredCalls.add((
                docId: docId,
                rev: revision,
                baseRev: baseRevision,
              ));
              if (conflictOnDoc1 && docId == 'doc-1') {
                throw const ApiException(
                  message: 'conflict',
                  statusCode: 409,
                  code: 'revision_conflict',
                );
              }
              return const <String, dynamic>{};
            },
            onInspect: (p) => inspectedIds.add('${p['id']}'),
            onRestored: () => restoredNotifications++,
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Summary capsule shows 2 docs, 5 revisions, and time range on a single horizontal row
      expect(find.text('已自动编辑 2 篇文章 · 共 5 处修订'), findsOneWidget);
      final tStart = formatAgentCheckpointTime(proposals.first['updatedAt']);
      final tEnd = formatAgentCheckpointTime(proposals.last['updatedAt']);
      expect(find.text('$tStart–$tEnd'), findsOneWidget);

      final pillRect = tester.getRect(
        find.byKey(const ValueKey('agent-checkpoint-group-pill')),
      );
      final bookmarkRect = tester.getRect(find.byIcon(LucideIcons.bookmark));
      final inspectRect = tester.getRect(
        find.byKey(const ValueKey('agent-checkpoint-group-inspect')),
      );
      final toggleRect = tester.getRect(
        find.byKey(const ValueKey('agent-checkpoint-group-toggle')),
      );

      expect(pillRect.height, lessThanOrEqualTo(40.0));
      expect(inspectRect.width, lessThan(120.0));
      expect(toggleRect.width, lessThan(120.0));
      expect(
        (inspectRect.center.dy - bookmarkRect.center.dy).abs(),
        lessThan(2.0),
      );
      expect(
        (toggleRect.center.dy - bookmarkRect.center.dy).abs(),
        lessThan(2.0),
      );

      // Collapsed detail rows are hidden
      expect(
        find.byKey(const ValueKey('agent-checkpoint-group-row-p1')),
        findsNothing,
      );

      // Clicking 查看变更 while collapsed opens latest proposal (p5)
      await tester.tap(
        find.byKey(const ValueKey('agent-checkpoint-group-inspect')),
      );
      await tester.pump();
      expect(inspectedIds, <String>['p5']);

      // Expand details
      await tester.tap(
        find.byKey(const ValueKey('agent-checkpoint-group-toggle')),
      );
      await tester.pumpAndSettle();

      expect(find.text('收起'), findsOneWidget);
      for (final p in proposals) {
        expect(
          find.byKey(ValueKey('agent-checkpoint-group-row-${p['id']}')),
          findsOneWidget,
        );
      }
      // p1, p2 are older revisions of doc-1 (p4 is latest); p3 is older revision of doc-2 (p5 is latest) -> 3 older revision hints!
      expect(find.text('较早修订'), findsNWidgets(3));

      // Inspect individual row p3
      await tester.tap(
        find.byKey(const ValueKey('agent-checkpoint-group-row-inspect-p3')),
      );
      await tester.pump();
      expect(inspectedIds.last, 'p3');

      // Restore row p5 succeeds independently
      await tester.tap(
        find.byKey(const ValueKey('agent-checkpoint-group-row-restore-p5')),
      );
      await tester.pumpAndSettle();
      expect(restoredCalls.last, (docId: 'doc-2', rev: 2, baseRev: 3));
      expect(restoredNotifications, 1);
      expect(find.text('已恢复改前'), findsOneWidget);

      // Restore row p1 with 409 shows conflict error inline
      conflictOnDoc1 = true;
      await tester.tap(
        find.byKey(const ValueKey('agent-checkpoint-group-row-restore-p1')),
      );
      await tester.pumpAndSettle();
      expect(find.textContaining('文档已有更新修改'), findsOneWidget);
    },
  );

  testWidgets(
    'AgentCheckpointGroup shows single-document title when all revisions edit one doc and auto-expands when focusedProposalId matches',
    (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(720, 800);
      addTearDown(tester.view.reset);

      final proposals = [
        _autoEdit(
          id: 's1',
          docId: 'doc-only',
          baseRevision: 1,
          appliedRevision: 2,
          updatedAt: '2026-12-05T08:21:00Z',
        ),
        _autoEdit(
          id: 's2',
          docId: 'doc-only',
          baseRevision: 2,
          appliedRevision: 3,
          updatedAt: '2026-12-05T08:21:00Z',
        ),
      ];

      await tester.pumpWidget(
        _wrap(
          AgentCheckpointGroup(
            proposals: proposals,
            focusedProposalId: 's1',
            resolveTitle: (_) => '读懂 Pi AI',
            restoreVersion: (_, _, _) async => const <String, dynamic>{},
            onInspect: (_) {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('已自动编辑《读懂 Pi AI》· 2 处修订'), findsOneWidget);
      // Same HH:mm displays single timestamp without range dash
      final stamp = formatAgentCheckpointTime(proposals.first['updatedAt'])!;
      expect(find.text(stamp), findsWidgets);
      expect(find.text('$stamp–$stamp'), findsNothing);
      // Auto-expanded because focusedProposalId == 's1'
      expect(
        find.byKey(const ValueKey('agent-checkpoint-group-row-s1')),
        findsOneWidget,
      );
    },
  );
}
