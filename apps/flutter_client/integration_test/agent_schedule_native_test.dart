import 'package:dio/dio.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_conversation_schedules.dart';
import 'package:dontskb_client/features/agent/agent_feedback.dart';
import 'package:dontskb_client/features/agent/agent_schedule_receipt.dart';
import 'package:dontskb_client/features/agent/agent_schedule_time.dart';
import 'package:dontskb_client/platform/device_time.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';

class _Api extends ApiClient {
  _Api(this.zone) : super(origin: Uri.parse('http://localhost'));
  final String zone;
  Map<String, dynamic>? sent;
  String? sentPath;
  late final record = {
    'id': 's',
    'createdByTaskId': 't',
    'instruction': '汇总新文章',
    'type': 'cron',
    'runAt': null,
    'cron': '0 9 * * 1-5',
    'nextRunAt': '2030-01-07T01:00:00Z',
    'timeZone': zone,
    'version': 1,
    'status': 'active',
  };
  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async => [record];
  @override
  Future<Object?> post(
    String path, {
    Map<String, dynamic>? query,
    Object? data,
    CancelToken? cancelToken,
  }) async {
    sentPath = path;
    sent = Map<String, dynamic>.from(data as Map);
    return {
      ...record,
      for (final key in ['instruction', 'type', 'runAt', 'cron', 'timeZone'])
        key: sent![key],
      'version': 2,
    };
  }
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  testWidgets('device time zone and native receipt editor', (tester) async {
    final zone = await tester.runAsync(readDeviceTimeZone);
    expect(zone, isNotNull);
    expect(scheduleZone(zone!), isNotNull);
    final api = _Api(zone);
    final store = AgentConversationSchedules(
      api: api,
      conversationId: 'c',
      isCurrent: () => true,
      feedback: AgentFeedback(),
      onChanged: () {},
    );
    await store.reload();
    await tester.pumpWidget(
      buildWorkspaceShadApp(
        themeMode: ThemeMode.light,
        appBuilder: (_) => MaterialApp(
          theme: workspaceTheme(Brightness.light),
          home: Scaffold(
            body: Center(
              child: AgentScheduleReceipt(
                record: store.forTask('t').single,
                store: store,
              ),
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.textContaining('工作日 09:00'), findsOneWidget);
    await tester.tap(find.byTooltip('编辑定时任务'));
    await tester.pumpAndSettle();
    await tester.enterText(
      find.byKey(const ValueKey('schedule-instruction')),
      '整理本周的文章',
    );
    FocusManager.instance.primaryFocus?.unfocus();
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('保存'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('保存'));
    await tester.pumpAndSettle();
    expect(
      api.sentPath,
      '/api/v1/agent/conversations/c/schedules/s/changes',
      reason: tester
          .widgetList<Text>(find.byType(Text))
          .map((widget) => widget.data)
          .join(' '),
    );
    expect(api.sent?['expectedVersion'], 1);
    expect(api.sent?['instruction'], '整理本周的文章');
    expect(api.sent?['timeZone'], zone);
    expect(store.forTask('t').single.instruction, '整理本周的文章');
    expect(find.byKey(const ValueKey('schedule-instruction')), findsNothing);
    await tester.pumpWidget(const SizedBox.shrink());
  });
}
