import 'package:flutter/widgets.dart';

import 'agent_excerpt.dart';
import 'agent_goal_operation.dart';
import 'agent_input_uploads.dart';
import 'agent_protocol.dart';
import 'agent_workflow.dart';
import 'agent_workspace_data.dart';

typedef AgentDraftTarget = ({
  Map<String, dynamic> ref,
  String title,
  String? versionLabel,
});

typedef AgentArticleDraft = ({
  AgentWorkspaceArticleSource source,
  AgentDocumentDraft? target,
  String? documentTitle,
  String conversation,
  Object? owner,
});

typedef AgentDraftSnapshot = ({
  TextEditingValue input,
  List<AgentInputUpload> files,
  Map<String, String> documents,
  Map<String, String> captures,
  Map<String, String> skills,
  AgentExcerpt? excerpt,
  AgentWorkflow? workflow,
  AgentGoalTarget? adjustmentTarget,
  AgentDraftTarget? target,
  AgentArticleDraft? article,
});

/// The editable composer and its in-memory drafts, scoped to account and conversation.
typedef AgentDraftBook =
    Map<({Object? owner, String? conversation}), AgentDraftSnapshot>;

class AgentConversationDraft {
  AgentConversationDraft({
    required this.accountScoped,
    required this._owner,
    AgentDraftBook? book,
  }) : _saved = book ?? {};

  final bool accountScoped;
  final input = TextEditingController();
  final documents = <String, String>{};
  final captures = <String, String>{};
  final skills = <String, String>{};
  List<AgentInputUpload> files = [];
  AgentExcerpt? excerpt;
  AgentWorkflow? workflow;
  AgentGoalTarget? adjustmentTarget;
  AgentDraftTarget? target;
  AgentArticleDraft? article;

  Object? _owner;
  String? _conversation;
  final AgentDraftBook _saved;

  AgentArticleDraft? articleFor(String? conversation, Object? owner) {
    final draft = article;
    return draft != null &&
            draft.conversation == conversation &&
            (!accountScoped || (owner != null && owner == draft.owner))
        ? draft
        : null;
  }

  AgentDraftSnapshot snapshot(String? conversation, Object? owner) => (
    input: input.value,
    files: files,
    documents: Map.of(documents),
    captures: Map.of(captures),
    skills: Map.of(skills),
    excerpt: excerpt,
    workflow: workflow,
    adjustmentTarget: adjustmentTarget,
    target: target,
    article: articleFor(conversation, owner),
  );

  bool belongsTo(Object? owner) =>
      !accountScoped || (owner != null && owner == _owner);

  bool matches(String? conversation, Object? owner) =>
      _conversation == conversation && belongsTo(owner);

  void adopt(String conversation, Object? owner) {
    _saved.remove((owner: owner, conversation: null));
    _conversation = conversation;
    _owner = owner;
  }

  void remember(String? conversation, Object? owner) {
    if (!matches(conversation, owner)) return;
    _saved[(owner: owner, conversation: conversation)] = snapshot(
      conversation,
      owner,
    );
  }

  void restore(String? conversation, Object? owner, {String? pendingSteer}) {
    _conversation = conversation;
    _owner = owner;
    final saved = _saved[(owner: owner, conversation: conversation)];
    files = saved?.files ?? [];
    input.value = pendingSteer == null
        ? saved?.input.copyWith(composing: TextRange.empty) ??
              const TextEditingValue()
        : TextEditingValue(
            text: pendingSteer,
            selection: TextSelection.collapsed(offset: pendingSteer.length),
          );
    documents
      ..clear()
      ..addAll(saved?.documents ?? const {});
    captures
      ..clear()
      ..addAll(saved?.captures ?? const {});
    skills
      ..clear()
      ..addAll(saved?.skills ?? const {});
    excerpt = saved?.excerpt;
    workflow = saved?.workflow;
    adjustmentTarget = saved?.adjustmentTarget;
    target = saved?.target;
    article = saved?.article;
  }

  void consume(AgentDraftSnapshot sent) {
    if (input.text == sent.input.text) input.clear();
    if (identical(excerpt, sent.excerpt)) excerpt = null;
    if (identical(workflow, sent.workflow)) workflow = null;
    if (adjustmentTarget == sent.adjustmentTarget) adjustmentTarget = null;
    if (identical(target, sent.target)) target = null;
    if (identical(article, sent.article)) article = null;
    _removeSent(documents, sent.documents);
    _removeSent(captures, sent.captures);
    _removeSent(skills, sent.skills);
  }

  void restoreRejected(AgentDraftSnapshot sent) {
    final emptyInput = input.text.isEmpty;
    if (emptyInput) {
      adjustmentTarget ??= sent.adjustmentTarget;
      input.value = sent.input.copyWith(composing: TextRange.empty);
    }
    _restoreMissing(documents, sent.documents);
    _restoreMissing(captures, sent.captures);
    _restoreMissing(skills, sent.skills);
    excerpt ??= sent.excerpt;
    workflow ??= sent.workflow;
    target ??= sent.target;
    if (emptyInput && workflow == null && target == null) {
      article ??= sent.article;
    }
  }

  void _removeSent(Map<String, String> current, Map<String, String> sent) {
    for (final entry in sent.entries) {
      if (current[entry.key] == entry.value) current.remove(entry.key);
    }
  }

  void _restoreMissing(Map<String, String> current, Map<String, String> sent) {
    for (final entry in sent.entries) {
      current.putIfAbsent(entry.key, () => entry.value);
    }
  }

  void dispose() => input.dispose();
}
