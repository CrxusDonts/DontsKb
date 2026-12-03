typedef AgentNotice = ({String message, Future<void> Function()? retry});

enum AgentFeedbackSource {
  list,
  selection,
  fork,
  stream,
  schedules,
  modelCatalog,
  modelSelection,
  approval,
  proposal,
  submission,
  queue,
  goal,
}

/// A successful request clears only the feedback owned by that operation.
class AgentFeedback {
  final _notices = <AgentFeedbackSource, AgentNotice>{};

  Iterable<AgentNotice> get notices => _notices.values;

  void set(
    AgentFeedbackSource source,
    String? message, {
    Future<void> Function()? retry,
  }) {
    _notices.remove(source);
    if (message != null) _notices[source] = (message: message, retry: retry);
  }

  void leaveConversation() {
    _notices.removeWhere((source, _) => source != AgentFeedbackSource.list);
  }
}
