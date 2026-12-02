import 'package:flutter/foundation.dart';
import 'package:val_highlight/advanced.dart';
import 'package:val_highlight/languages/all.dart';

typedef WorkspaceSyntax = ({String label, HighlightResult? tokens});

const _mermaid = Grammar(
  name: 'mermaid',
  rules: [
    TokenRule(r'%%[^\n]*', scope: Scopes.comment),
    QuotedString('"'),
    QuotedString("'"),
    TokenRule(r'(?:--+|==+|\.\.+)[>|x)o]?|<--+|\|', scope: Scopes.operator),
    TokenRule(r'\b\d+(?:\.\d+)?\b', scope: Scopes.number),
    KeywordRule({
      Scopes.keyword: [
        'graph',
        'flowchart',
        'sequenceDiagram',
        'classDiagram',
        'stateDiagram',
        'erDiagram',
        'gantt',
        'pie',
        'journey',
        'gitGraph',
        'mindmap',
        'timeline',
        'quadrantChart',
        'requirementDiagram',
        'architecture',
        'block',
        'packet',
        'xychart',
        'sankey',
        'kanban',
        'radar',
        'subgraph',
        'end',
        'direction',
        'participant',
        'actor',
        'activate',
        'deactivate',
        'autonumber',
        'loop',
        'alt',
        'else',
        'opt',
        'par',
        'and',
        'rect',
        'note',
        'Note',
        'over',
        'right',
        'left',
        'of',
        'as',
        'title',
        'section',
        'class',
        'classDef',
        'style',
        'linkStyle',
        'click',
        'accTitle',
        'accDescr',
      ],
      Scopes.literal: ['TB', 'TD', 'BT', 'LR', 'RL', 'true', 'false'],
    }),
  ],
);
const _console = Grammar(
  name: 'console',
  aliases: ['shellsession', 'shell-session'],
  rules: [
    RegionRule(
      begin: r'^\s{0,3}[/~\w.\[\]()@-]*[>%$#] ?',
      end: r'$',
      beginScope: Scopes.meta,
      embed: bashLanguage,
    ),
  ],
);
const _http = Grammar(
  name: 'http',
  rules: [
    TokenRule(
      r'^(?:GET|HEAD|POST|PUT|PATCH|DELETE|CONNECT|OPTIONS|TRACE)\b',
      scope: Scopes.keyword,
    ),
    TokenRule(r'HTTP/\d(?:\.\d)?', scope: Scopes.meta),
    TokenRule(r'\b\d{3}\b', scope: Scopes.number),
    TokenRule(r'^[\w-]+(?=:)', scope: Scopes.attribute),
  ],
);
const _products = {
  'dontskb-chart': '图表',
  'dontskb-metrics': '指标卡',
  'dontskb-timeline': '时间线',
  'dontskb-tabs': '分栏视图',
};

final _languages = allLanguagesRegistry()
  ..add(_mermaid)
  ..add(_http)
  ..add(_console);

/// Highlight only a declared language or recognized filename, preserving offsets
/// into the original source. The cap matches the editor's code-preview contract.
Future<WorkspaceSyntax> workspaceSyntax(
  String source,
  String fileName,
  String? hint,
) {
  final input = (source: source, fileName: fileName, hint: hint);
  if (source.length >= 4096 && source.length <= 120000) {
    return compute(_highlight, input, debugLabel: 'Agent artifact syntax');
  }
  return Future.value(_highlight(input));
}

WorkspaceSyntax _highlight(
  ({String source, String fileName, String? hint}) input,
) {
  final fileName = input.fileName;
  final source = input.source;
  final base = fileName.split('/').last;
  final suffix = base.lastIndexOf('.');
  final hint = input.hint?.trim() ?? '';
  final extension = suffix > 0 ? base.substring(suffix + 1) : base;
  final name = (hint.isEmpty ? extension : hint).toLowerCase();
  final extra = _products[name];
  final alias = switch (name) {
    'sh' || 'shell' || 'zsh' => 'bash',
    'svg' || 'htm' || 'vue' || 'svelte' => 'html',
    'proto' => 'protobuf',
    'python3' => 'python',
    'ts' => 'typescript',
    'js' => 'javascript',
    'docker' => 'dockerfile',
    _ => name,
  };
  final grammar =
      _languages.lookup(extra == null ? alias : 'json') ??
      (hint.isEmpty ? _languages.forFileName(fileName) : null);
  if ((hint.isEmpty && suffix <= 0 && grammar == null) ||
      name.isEmpty ||
      const {'txt', 'text', 'plain', 'plaintext'}.contains(name)) {
    return (label: '纯文本', tokens: null);
  }
  if (grammar == null) return (label: '$name（未启用高亮）', tokens: null);
  final label = extra ?? _languageLabel(grammar.name);
  if (source.isEmpty || source.length > 120000 || fileName.length > 1024) {
    return (label: label, tokens: null);
  }
  try {
    final result = Highlighter(registry: _languages)
        .highlight(source, language: grammar);
    return (label: label, tokens: result.tokenCount <= 20000 ? result : null);
  } on Exception {
    return (label: label, tokens: null);
  }
}

String _languageLabel(String language) => switch (language) {
  'typescript' => 'TypeScript',
  'tsx' => 'TSX',
  'javascript' => 'JavaScript',
  'jsx' => 'JSX',
  'csharp' => 'C#',
  'cpp' => 'C++',
  'objectivec' => 'Objective-C',
  'json' => 'JSON',
  'yaml' => 'YAML',
  'ini' || 'toml' => 'INI / TOML',
  'groovy' => 'Groovy / Gradle',
  'graphql' => 'GraphQL',
  'protobuf' => 'Protocol Buffers',
  'bash' => 'Shell / Bash',
  'powershell' => 'PowerShell',
  'html' || 'xml' => 'HTML / XML',
  'css' => 'CSS',
  'scss' => 'SCSS',
  'sql' => 'SQL',
  'php' => 'PHP',
  'diff' => 'Diff / Patch',
  'console' => '终端会话',
  'http' => 'HTTP',
  _ => language[0].toUpperCase() + language.substring(1),
};
