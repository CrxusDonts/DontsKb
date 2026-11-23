import 'package:dio/dio.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/documents/workspace_home.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

class _Api extends ApiClient {
  _Api() : super(origin: Uri.parse('https://example.test'));
  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async => {'recent': []};
}

void main() {
  testWidgets('workspace home exposes the HTML import action', (tester) async {
    var called = false;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: WorkspaceHome(
            api: _Api(),
            onCreate: () {},
            onImport: () {},
            onOpenDocument: (_) {},
            onImportHtml: () => called = true,
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('导入 HTML'));
    expect(called, isTrue);
  });
}
