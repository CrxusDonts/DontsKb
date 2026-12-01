enum WorkspaceActivityRange {
  week('7d', '7 天'),
  month('30d', '30 天'),
  all('all', '全部');

  const WorkspaceActivityRange(this.query, this.label);
  final String query;
  final String label;
}

class WorkspaceActivityCounts {
  const WorkspaceActivityCounts({
    this.editedPages = 0,
    this.newCaptures = 0,
    this.activeConversations = 0,
  });

  WorkspaceActivityCounts.fromJson(Map<dynamic, dynamic> json)
    : editedPages = json['editedPages'] as int,
      newCaptures = json['newCaptures'] as int,
      activeConversations = json['activeConversations'] as int;

  final int editedPages;
  final int newCaptures;
  final int activeConversations;

  int get writing => editedPages + newCaptures;
}

class WorkspaceActivitySummary {
  WorkspaceActivitySummary.fromJson(Object? raw) : this._fromJson(raw as Map);

  WorkspaceActivitySummary._fromJson(Map<dynamic, dynamic> json)
    : from = _activityDate(json['from']),
      to = _activityDate(json['to']),
      counts = WorkspaceActivityCounts.fromJson(json),
      activeDays = json['activeDays'] as int,
      modelRequests = json['modelRequests'] as int,
      knownTokens = json['knownTokens'] as int?,
      unknownRequests = json['unknownRequests'] as int,
      topModel = json['topModel'] as String?,
      days = {
        for (final day in (json['days'] as List).cast<Map>())
          _activityDate(day['date']): WorkspaceActivityCounts.fromJson(day),
      };

  final DateTime from;
  final DateTime to;
  final WorkspaceActivityCounts counts;
  final int activeDays;
  final int modelRequests;
  final int? knownTokens;
  final int unknownRequests;
  final String? topModel;
  final Map<DateTime, WorkspaceActivityCounts> days;

  WorkspaceActivityCounts on(DateTime date) =>
      days[date] ?? const WorkspaceActivityCounts();
}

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
