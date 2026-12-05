// Shares Flutter Material primitives with EditorView loading overlay.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../data/api_client.dart';
import '../data/session.dart';
import '../ui/core/ui_core.dart'
    show KbMotion, KbSkeleton, KbTokensBuildContext;

class EditorAppearance extends InheritedWidget {
  const EditorAppearance({
    super.key,
    required this.serif,
    required this.wide,
    required super.child,
  });

  final bool serif;
  final bool wide;

  static EditorAppearance? of(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<EditorAppearance>();

  @override
  bool updateShouldNotify(EditorAppearance oldWidget) =>
      serif != oldWidget.serif || wide != oldWidget.wide;
}

class EditorSnapshot {
  const EditorSnapshot({required this.content, this.title, this.dirty});

  final Map<String, dynamic> content;
  final String? title;
  final bool? dirty;
}

Map<String, Object?> editorClipboardScope(SessionController? session) {
  final account = session?.account;
  if (session == null || account == null || session.reauthenticationRequired) {
    return {};
  }
  return {'workspaceId': account.id, 'origin': session.api.origin};
}

Future<List<Map<String, String>>> findEditorLinkDocuments(
  ApiClient api,
  String query,
) async {
  final term = query.trim();
  final result = term.isEmpty
      ? await api.get('/api/v1/documents', query: {'limit': 12})
      : await api.get(
          '/api/v1/search',
          query: {'q': term, 'scope': 'documents', 'limit': 12},
        );
  final rows = term.isEmpty
      ? (result is List ? result : const <Object?>[])
      : (result is Map && result['items'] is List
            ? result['items'] as List
            : const <Object?>[]);
  return [
    for (final item in rows.whereType<Map>().take(12))
      if ((term.isEmpty ? item['id'] : item['documentId']) case final String id
          when id.isNotEmpty && (term.isEmpty || item['type'] == 'document'))
        {
          'documentId': id,
          'label':
              item['title'] is String && (item['title'] as String).isNotEmpty
              ? item['title'] as String
              : '无标题',
        },
  ];
}

class EditorLoadingSkeleton extends StatelessWidget {
  const EditorLoadingSkeleton({super.key, required this.visible});

  final bool visible;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final animate = KbMotion.shouldAnimateAmbient(context);
    return Positioned.fill(
      child: IgnorePointer(
        ignoring: !visible,
        child: AnimatedOpacity(
          opacity: visible ? 1 : 0,
          duration: animate ? const Duration(milliseconds: 180) : Duration.zero,
          child: ColoredBox(
            color: kb.readingSurfaceSolid,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(20, 22, 20, 16),
              child: KbSkeleton(
                enabled: visible,
                child: SingleChildScrollView(
                  physics: const NeverScrollableScrollPhysics(),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Container(
                        height: 20,
                        width: 220,
                        decoration: BoxDecoration(
                          color: kb.hairline,
                          borderRadius: kb.borderRadiusRibbon,
                        ),
                      ),
                      const SizedBox(height: 16),
                      for (final width in const [
                        double.infinity,
                        double.infinity,
                        240.0,
                      ]) ...[
                        Container(
                          height: 12,
                          width: width,
                          decoration: BoxDecoration(
                            color: kb.well,
                            borderRadius: kb.borderRadiusRibbon,
                          ),
                        ),
                        const SizedBox(height: 9),
                      ],
                      const SizedBox(height: 8),
                      Container(
                        height: 120,
                        width: double.infinity,
                        decoration: BoxDecoration(
                          color: kb.well,
                          borderRadius: kb.borderRadiusTile,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
