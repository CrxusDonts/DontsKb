enum AgentInsertMode { cursor, append, replace }

enum AgentInsertResult {
  inserted,
  staleSelection,
  unavailable,
  invalid,
  unknown,
}

class AgentExcerpt {
  const AgentExcerpt({
    required this.text,
    this.prompt,
    this.autoSend = false,
    this.id,
    this.editorSession,
  });

  final String text;
  final String? prompt;
  final bool autoSend;
  final int? id;
  final String? editorSession;

  String quoteWith(String question) {
    final quote = text
        .replaceAll(RegExp(r'\r\n?'), '\n')
        .split('\n')
        .map((line) => '> $line')
        .join('\n');
    return '$quote\n\n$question';
  }
}
