enum WorkspaceActivityRange {
  week('7d', '7 天'),
  month('30d', '30 天'),
  all('all', '全部');

  const WorkspaceActivityRange(this.query, this.label);
  final String query;
  final String label;
}

class WorkspaceActivityCounts {
  const WorkspaceActivityCounts.zero()
    : editedPages = 0,
      newCaptures = 0,
      activeConversations = 0;

  WorkspaceActivityCounts.fromJson(Map<dynamic, dynamic> json)
    : editedPages = _count(json['editedPages']),
      newCaptures = _count(json['newCaptures']),
      activeConversations = _count(json['activeConversations']);

  final int? editedPages;
  final int? newCaptures;
  final int? activeConversations;

  int? get writing => switch ((editedPages, newCaptures)) {
    (final int pages, final int captures) => pages + captures,
    _ => null,
  };

  String get description {
    if (editedPages == 0 && newCaptures == 0 && activeConversations == 0) {
      return '当天没有活动';
    }
    return [
      if (editedPages != null) '编辑 $editedPages 篇',
      if (newCaptures != null) '收集 $newCaptures 条',
      if (activeConversations != null) '会话 $activeConversations 个',
    ].join(' · ');
  }
}

class WorkspaceActivitySummary {
  WorkspaceActivitySummary.fromJson(Object? raw) : this._fromJson(raw as Map);

  WorkspaceActivitySummary._fromJson(Map<dynamic, dynamic> json)
    : from = _activityDate(json['from']),
      to = _activityDate(json['to']),
      counts = WorkspaceActivityCounts.fromJson(json),
      activeDays = _count(json['activeDays']),
      modelRequests = _count(json['modelRequests']),
      totalTokens = json['unknownRequests'] == 0
          ? _count(json['knownTokens'])
          : null,
      topModel = (json['topModel'] as String?)?.trim(),
      days = json['days'] is List
          ? {
              for (final day in (json['days'] as List).cast<Map>())
                _activityDate(day['date']): WorkspaceActivityCounts.fromJson(
                  day,
                ),
            }
          : null;

  final DateTime from;
  final DateTime to;
  final WorkspaceActivityCounts counts;
  final int? activeDays;
  final int? modelRequests;
  final int? totalTokens;
  final String? topModel;
  final Map<DateTime, WorkspaceActivityCounts>? days;

  WorkspaceActivityCounts on(DateTime date) =>
      days![date] ?? const WorkspaceActivityCounts.zero();
}

int? _count(Object? value) => value is int && value >= 0 ? value : null;

// Date keys represent calendar labels, so UTC arithmetic avoids DST gaps.
DateTime _activityDate(Object? raw) =>
    DateTime.parse('${raw as String}T00:00:00Z');

String activityDateKey(DateTime date) =>
    date.toIso8601String().split('T').first;

String activityDateLabel(DateTime date, {bool includeYear = false}) =>
    '${includeYear ? '${date.year} 年 ' : ''}${date.month} 月 ${date.day} 日';

enum WorkspaceActivityKind {
  document('页面'),
  capture('收集'),
  conversation('Agent 会话');

  const WorkspaceActivityKind(this.label);
  final String label;
}

class WorkspaceActivityItem {
  WorkspaceActivityItem.fromJson(Map<dynamic, dynamic> json)
    : kind = WorkspaceActivityKind.values.byName(json['kind'] as String),
      id = json['id'] as String,
      title = json['title'] as String;

  final WorkspaceActivityKind kind;
  final String id;
  final String title;
}

class WorkspaceActivityPage {
  WorkspaceActivityPage.fromJson(Object? raw) : this._fromJson(raw as Map);

  WorkspaceActivityPage._fromJson(Map<dynamic, dynamic> json)
    : items = (json['items'] as List)
          .cast<Map>()
          .map(WorkspaceActivityItem.fromJson)
          .toList(),
      page = json['page'] as int,
      pageSize = json['pageSize'] as int,
      total = json['total'] as int;

  final List<WorkspaceActivityItem> items;
  final int page;
  final int pageSize;
  final int total;

  bool get hasNext => page * pageSize < total;
  int get totalPages =>
      pageSize > 0 ? (total + pageSize - 1) ~/ pageSize : page;
}
