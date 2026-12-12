import 'dart:async';
import 'dart:convert';

import 'package:flutter/widgets.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'agent_excerpt.dart';
import 'agent_goal_operation.dart';
import 'agent_input_uploads.dart';
import 'agent_protocol.dart';
import 'agent_replace_task_support.dart';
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
  bool readOnly,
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
    this.preferences,
    this.persistToDevice = false,
    String? origin,
    this.onRestored,
    this.persistDebounce = const Duration(milliseconds: 350),
  }) : _saved = book ?? {},
       _origin = origin ?? '' {
    input.addListener(_handleInputChanged);
  }

  static String storageKey({
    required String origin,
    required Object? owner,
    required String? conversation,
    required bool accountScoped,
  }) {
    final ownerSegment = accountScoped ? '$owner' : '_';
    final convSegment = conversation ?? '__new__';
    return 'agent.draft.v1|$origin|$ownerSegment|$convSegment';
  }

  final bool accountScoped;
  final SharedPreferencesAsync? preferences;
  final bool persistToDevice;
  final String _origin;
  final VoidCallback? onRestored;
  final Duration persistDebounce;
  bool readOnly = false;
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
  AgentReplaceTaskTarget? replaceTask;
  AgentDraftSnapshot? _replaceBackup;

  Object? _owner;
  String? _conversation;
  final AgentDraftBook _saved;
  final Map<
    ({Object? owner, String? conversation}),
    ({AgentReplaceTaskTarget target, AgentDraftSnapshot? backup})
  >
  _savedReplace = {};
  SharedPreferencesAsync? _resolvedPreferences;
  bool _preferencesUnavailable = false;
  Timer? _persistTimer;
  bool _restoring = false;
  bool _disposed = false;
  int _restoreGeneration = 0;

  SharedPreferencesAsync? _prefsOrNull() {
    if (_preferencesUnavailable) return null;
    if (preferences case final provided?) return provided;
    if (!persistToDevice) return null;
    if (_resolvedPreferences case final resolved?) return resolved;
    try {
      return _resolvedPreferences = SharedPreferencesAsync();
    } catch (_) {
      _preferencesUnavailable = true;
      return null;
    }
  }

  String? _storageKeyFor(String? conversation, Object? owner) {
    if (_prefsOrNull() == null) return null;
    if (accountScoped && owner == null) return null;
    return storageKey(
      origin: _origin,
      owner: owner,
      conversation: conversation,
      accountScoped: accountScoped,
    );
  }

  void _handleInputChanged() {
    if (_restoring || _disposed) return;
    schedulePersist();
  }

  void schedulePersist() {
    if (_disposed || _prefsOrNull() == null) return;
    final conversation = _conversation;
    final owner = _owner;
    if (_storageKeyFor(conversation, owner) == null) return;
    _persistTimer?.cancel();
    _persistTimer = Timer(persistDebounce, () {
      _persistTimer = null;
      if (_disposed || !matches(conversation, owner)) return;
      unawaited(_persistScope(conversation, owner));
    });
  }

  Future<void> flushPersist() async {
    _persistTimer?.cancel();
    _persistTimer = null;
    if (_disposed) return;
    await _persistScope(_conversation, _owner);
  }

  Future<void> _persistScope(String? conversation, Object? owner) async {
    final prefs = _prefsOrNull();
    final key = _storageKeyFor(conversation, owner);
    if (prefs == null || key == null) return;
    final snap = matches(conversation, owner)
        ? (replaceTask != null ? _replaceBackup : snapshot(conversation, owner))
        : _saved[(owner: owner, conversation: conversation)];
    final text = snap?.input.text ?? '';
    final docs = snap?.documents ?? const <String, String>{};
    final caps = snap?.captures ?? const <String, String>{};
    final sk = snap?.skills ?? const <String, String>{};
    try {
      if (text.isEmpty &&
          docs.isEmpty &&
          caps.isEmpty &&
          sk.isEmpty &&
          snap?.readOnly != true) {
        await prefs.remove(key);
      } else {
        await prefs.setString(
          key,
          jsonEncode({
            'text': text,
            'documents': docs,
            'captures': caps,
            'skills': sk,
            'readOnly': snap?.readOnly ?? false,
          }),
        );
      }
    } catch (_) {
      // Safe in-memory fallback when local preferences are unavailable.
    }
  }

  Future<void> _removePersistedScope(
    String? conversation,
    Object? owner,
  ) async {
    final prefs = _prefsOrNull();
    final key = _storageKeyFor(conversation, owner);
    if (prefs == null || key == null) return;
    try {
      await prefs.remove(key);
    } catch (_) {
      // Safe in-memory fallback when local preferences are unavailable.
    }
  }

  Future<void> _hydrateFromStorage(
    String? conversation,
    Object? owner,
    int generation,
  ) async {
    final prefs = _prefsOrNull();
    final key = _storageKeyFor(conversation, owner);
    if (prefs == null || key == null) return;
    try {
      final raw = await prefs.getString(key);
      if (_disposed ||
          generation != _restoreGeneration ||
          !matches(conversation, owner) ||
          raw == null ||
          raw.isEmpty) {
        return;
      }
      // Do not overwrite text/context the user already started typing.
      if (input.text.isNotEmpty ||
          documents.isNotEmpty ||
          captures.isNotEmpty ||
          skills.isNotEmpty) {
        return;
      }
      final decoded = jsonDecode(raw);
      if (decoded is! Map) return;
      final map = Map<String, dynamic>.from(decoded);
      final text = map['text'] is String ? map['text'] as String : '';
      Map<String, String> readStringMap(Object? value) {
        if (value is! Map) return const {};
        return <String, String>{
          for (final entry in value.entries)
            if (entry.key is String && entry.value is String)
              entry.key as String: entry.value as String,
        };
      }

      final docs = readStringMap(map['documents']);
      final caps = readStringMap(map['captures']);
      final sk = readStringMap(map['skills']);
      if (text.isEmpty &&
          docs.isEmpty &&
          caps.isEmpty &&
          sk.isEmpty &&
          map['readOnly'] != true) {
        return;
      }
      readOnly = map['readOnly'] == true;

      _restoring = true;
      try {
        input.value = TextEditingValue(
          text: text,
          selection: TextSelection.collapsed(offset: text.length),
        );
        documents
          ..clear()
          ..addAll(docs);
        captures
          ..clear()
          ..addAll(caps);
        skills
          ..clear()
          ..addAll(sk);
      } finally {
        _restoring = false;
      }
      _saved[(owner: owner, conversation: conversation)] = snapshot(
        conversation,
        owner,
      );
      onRestored?.call();
    } catch (_) {
      // Safe in-memory fallback when local preferences cannot be read.
    }
  }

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
    readOnly: readOnly,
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
    _persistTimer?.cancel();
    _persistTimer = null;
    _saved.remove((owner: owner, conversation: null));
    unawaited(_removePersistedScope(null, owner));
    _conversation = conversation;
    _owner = owner;
    unawaited(_persistScope(conversation, owner));
  }

  void remember(String? conversation, Object? owner) {
    if (!matches(conversation, owner)) return;
    _persistTimer?.cancel();
    _persistTimer = null;
    final scope = (owner: owner, conversation: conversation);
    _saved[scope] = snapshot(conversation, owner);
    if (replaceTask case final activeReplace?) {
      _savedReplace[scope] = (target: activeReplace, backup: _replaceBackup);
    } else {
      _savedReplace.remove(scope);
    }
    unawaited(_persistScope(conversation, owner));
  }

  void restore(String? conversation, Object? owner, {String? pendingSteer}) {
    _persistTimer?.cancel();
    _persistTimer = null;
    final generation = ++_restoreGeneration;
    _conversation = conversation;
    _owner = owner;
    final scope = (owner: owner, conversation: conversation);
    final saved = _saved[scope];
    final savedReplace = _savedReplace[scope];
    replaceTask = pendingSteer == null ? savedReplace?.target : null;
    _replaceBackup = pendingSteer == null ? savedReplace?.backup : null;
    files = saved?.files ?? [];
    _restoring = true;
    try {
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
    } finally {
      _restoring = false;
    }
    excerpt = saved?.excerpt;
    workflow = saved?.workflow;
    readOnly = saved?.readOnly ?? false;
    adjustmentTarget = saved?.adjustmentTarget;
    target = saved?.target;
    article = saved?.article;
    if (saved == null && pendingSteer == null) {
      unawaited(_hydrateFromStorage(conversation, owner, generation));
    }
  }

  void consume(AgentDraftSnapshot sent) {
    _persistTimer?.cancel();
    _persistTimer = null;
    _restoring = true;
    try {
      if (input.text == sent.input.text) input.clear();
    } finally {
      _restoring = false;
    }
    if (identical(excerpt, sent.excerpt)) excerpt = null;
    if (sent.readOnly) readOnly = false;
    if (identical(workflow, sent.workflow)) workflow = null;
    if (adjustmentTarget == sent.adjustmentTarget) adjustmentTarget = null;
    if (identical(target, sent.target)) target = null;
    if (identical(article, sent.article)) article = null;
    replaceTask = null;
    _replaceBackup = null;
    _savedReplace.remove((owner: _owner, conversation: _conversation));
    _removeSent(documents, sent.documents);
    _removeSent(captures, sent.captures);
    _removeSent(skills, sent.skills);
    _saved[(owner: _owner, conversation: _conversation)] = snapshot(
      _conversation,
      _owner,
    );
    unawaited(_persistScope(_conversation, _owner));
  }

  void restoreRejected(AgentDraftSnapshot sent) {
    final emptyInput = input.text.isEmpty;
    if (emptyInput) {
      if (sent.readOnly) readOnly = true;
      adjustmentTarget ??= sent.adjustmentTarget;
      _restoring = true;
      try {
        input.value = sent.input.copyWith(composing: TextRange.empty);
      } finally {
        _restoring = false;
      }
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
    schedulePersist();
  }

  void restoreForEdit(AgentDraftSnapshot sent) {
    _persistTimer?.cancel();
    _persistTimer = null;
    adjustmentTarget = sent.adjustmentTarget;
    _restoring = true;
    try {
      final text = sent.input.text;
      input.value = TextEditingValue(
        text: text,
        selection: TextSelection.collapsed(offset: text.length),
      );
      documents
        ..clear()
        ..addAll(sent.documents);
      captures
        ..clear()
        ..addAll(sent.captures);
      skills
        ..clear()
        ..addAll(sent.skills);
    } finally {
      _restoring = false;
    }
    excerpt = sent.excerpt;
    workflow = sent.workflow;
    readOnly = sent.readOnly;
    target = sent.target;
    article = workflow == null && target == null ? sent.article : null;
    schedulePersist();
  }

  void restoreTextForEdit(
    String text, {
    Map<String, String> documents = const {},
    Map<String, String> captures = const {},
  }) {
    _persistTimer?.cancel();
    _persistTimer = null;
    _restoring = true;
    try {
      input.value = TextEditingValue(
        text: text,
        selection: TextSelection.collapsed(offset: text.length),
      );
      this.documents
        ..clear()
        ..addAll(documents);
      this.captures
        ..clear()
        ..addAll(captures);
      skills.clear();
    } finally {
      _restoring = false;
    }
    excerpt = null;
    workflow = null;
    target = null;
    article = null;
    adjustmentTarget = null;
    replaceTask = null;
    _replaceBackup = null;
    _savedReplace.remove((owner: _owner, conversation: _conversation));
    schedulePersist();
  }

  void startReplaceTask(
    AgentReplaceTaskTarget replaceTarget, {
    required String text,
    required Map<String, String> documents,
    required Map<String, String> captures,
    AgentDraftTarget? targetRef,
    required List<AgentInputUpload> currentUploads,
  }) {
    _persistTimer?.cancel();
    _persistTimer = null;
    if (replaceTask == null) {
      files = List<AgentInputUpload>.of(currentUploads);
      _replaceBackup = snapshot(_conversation, _owner);
    }
    replaceTask = replaceTarget;
    files = <AgentInputUpload>[];
    _restoring = true;
    try {
      input.value = TextEditingValue(
        text: text,
        selection: TextSelection.collapsed(offset: text.length),
      );
      this.documents
        ..clear()
        ..addAll(documents);
      this.captures
        ..clear()
        ..addAll(captures);
      skills.clear();
    } finally {
      _restoring = false;
    }
    excerpt = null;
    workflow = null;
    adjustmentTarget = null;
    target = targetRef;
    article = null;
  }

  List<AgentInputUpload>? cancelReplaceTask() {
    if (replaceTask == null) return null;
    _persistTimer?.cancel();
    _persistTimer = null;
    final backup = _replaceBackup;
    replaceTask = null;
    _replaceBackup = null;
    _savedReplace.remove((owner: _owner, conversation: _conversation));
    if (backup != null) {
      files = List<AgentInputUpload>.of(backup.files);
      restoreForEdit(backup);
      return files;
    }
    files = <AgentInputUpload>[];
    restoreTextForEdit('');
    return files;
  }

  void clearReplaceTaskKeepingCurrentDraft() {
    if (replaceTask == null) return;
    replaceTask = null;
    _replaceBackup = null;
    _savedReplace.remove((owner: _owner, conversation: _conversation));
    schedulePersist();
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

  void dispose() {
    _disposed = true;
    _persistTimer?.cancel();
    _persistTimer = null;
    input.removeListener(_handleInputChanged);
    input.dispose();
  }
}
