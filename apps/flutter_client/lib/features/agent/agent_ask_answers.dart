class AgentAskAnswers {
  final _selections = <String, Set<String>>{};
  final _customTexts = <String, String>{};

  String customText(String questionId) => _customTexts[questionId] ?? '';

  void setCustomText(String questionId, String text) {
    _customTexts[questionId] = text;
  }

  bool isSelected(String questionId, Object? optionId) =>
      _selections[questionId]?.contains(optionId) ?? false;

  bool isAnswered(Map<String, dynamic> question) {
    final id = question['id'] as String;
    return _selections[id]?.isNotEmpty == true ||
        customText(id).trim().isNotEmpty;
  }

  void toggleOption(Map<String, dynamic> question, String optionId) {
    final id = question['id'] as String;
    final selected = _selections.putIfAbsent(id, () => <String>{});
    if (selected.remove(optionId)) return;
    if (question['selectionMode'] != 'multiple') selected.clear();
    selected.add(optionId);
  }

  AgentAskAnswerResult prepare(List<Map<String, dynamic>> questions) {
    final answers = <Map<String, dynamic>>[];
    for (final (index, question) in questions.indexed) {
      final id = question['id'] as String;
      final selected = _selections[id] ?? const <String>{};
      final custom = customText(id).trim();
      if (custom.length > 1000) {
        return AgentAskValidationFailure(index, '第 ${index + 1} 题的补充说明超过长度限制。');
      }
      if (selected.isEmpty && custom.isEmpty) {
        if (question['required'] == true) {
          return AgentAskValidationFailure(
            index,
            '请先完成第 ${index + 1} 题，或点击“跳过，由助手决定”。',
          );
        }
        continue;
      }
      answers.add({
        'questionId': id,
        'selectedOptionIds': selected.toList(),
        if (custom.isNotEmpty) 'customText': custom,
      });
    }
    return AgentAskPreparedAnswers(answers);
  }
}

sealed class AgentAskAnswerResult {
  const AgentAskAnswerResult();
}

final class AgentAskValidationFailure extends AgentAskAnswerResult {
  const AgentAskValidationFailure(this.questionIndex, this.message);

  final int questionIndex;
  final String message;
}

final class AgentAskPreparedAnswers extends AgentAskAnswerResult {
  const AgentAskPreparedAnswers(this.answers);

  final List<Map<String, dynamic>> answers;
}
