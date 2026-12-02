enum AgentView { home, draft, conversation, schedules, runs }

typedef AgentLocation = ({
  AgentView view,
  String? conversation,
  String? task,
  String? schedule,
});

AgentLocation agentLocation(
  AgentView view, {
  String? conversation,
  String? task,
  String? schedule,
}) => (view: view, conversation: conversation, task: task, schedule: schedule);

AgentLocation readAgentLocation(Uri uri) {
  final query = uri.queryParameters;
  if (query['conversation'] case final id? when id.isNotEmpty) {
    return agentLocation(
      AgentView.conversation,
      conversation: id,
      task: query['task'],
    );
  }
  if (query['view'] == 'runs') {
    return agentLocation(AgentView.runs, schedule: query['schedule']);
  }
  if (query['view'] == 'schedules') return agentLocation(AgentView.schedules);
  if (query['view'] == 'new' ||
      query.containsKey('document') ||
      query.containsKey('capture')) {
    return agentLocation(AgentView.draft);
  }
  return agentLocation(AgentView.home);
}

String agentLocationPath(AgentLocation location) {
  final query = <String, String>{
    if (location.view == AgentView.draft) 'view': 'new',
    if (location.view == AgentView.runs) 'view': 'runs',
    if (location.view == AgentView.schedules) 'view': 'schedules',
    'conversation': ?location.conversation,
    'task': ?location.task,
    'schedule': ?location.schedule,
  };
  return Uri(
    path: '/agent',
    queryParameters: query.isEmpty ? null : query,
  ).toString();
}
