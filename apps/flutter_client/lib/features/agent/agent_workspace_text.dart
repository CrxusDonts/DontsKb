// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../ui/core/ui_core.dart';
import 'agent_ui_kit.dart';
import 'agent_workspace_data.dart';

const _previewLimit = 262144;

class AgentWorkspacePreviewMode extends StatelessWidget {
  const AgentWorkspacePreviewMode({
    super.key,
    required this.label,
    required this.primary,
    required this.showSource,
    required this.onChanged,
    this.compact = false,
  });

  final String label, primary;
  final bool showSource;
  final ValueChanged<bool> onChanged;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Semantics(
      label: label,
      child: Container(
        padding: const EdgeInsets.all(2),
        decoration: BoxDecoration(
          color: kb.sidebar,
          borderRadius: kb.borderRadiusControl,
          border: Border.all(color: kb.line),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            _PreviewSegment(
              label: primary,
              selected: !showSource,
              compact: compact,
              onTap: () => onChanged(false),
            ),
            _PreviewSegment(
              label: '源码',
              selected: showSource,
              compact: compact,
              onTap: () => onChanged(true),
            ),
          ],
        ),
      ),
    );
  }
}

class _PreviewSegment extends StatelessWidget {
  const _PreviewSegment({
    required this.label,
    required this.selected,
    required this.compact,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final bool compact;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: onTap,
        child: Container(
          padding: EdgeInsets.symmetric(
            horizontal: compact ? 8 : 10,
            vertical: compact ? 3 : 4,
          ),
          decoration: BoxDecoration(
            color: selected ? kb.surface : Colors.transparent,
            borderRadius: kb.borderRadiusMenuItem,
            boxShadow: selected ? kb.shadowCard : null,
          ),
          child: Text(
            label,
            style: kb.uiTextStyle(
              fontSize: 12,
              fontWeight: selected ? FontWeight.w600 : FontWeight.w400,
              color: selected ? kb.fg : kb.fgMuted,
            ),
          ),
        ),
      ),
    );
  }
}

typedef _CodeSpan = ({int end, String scopes});

class AgentWorkspaceSource extends StatefulWidget {
  const AgentWorkspaceSource({
    super.key,
    required this.source,
    this.fileName,
    this.languageHint,
    this.framed = false,
  });

  final String? fileName, languageHint;
  final String source;
  final bool framed;

  @override
  State<AgentWorkspaceSource> createState() => _AgentWorkspaceSourceState();
}

class _AgentWorkspaceSourceState extends State<AgentWorkspaceSource> {
  static const _channel = MethodChannel('dontskb/code-preview');
  static const _highlightLimit = 120000;
  late String _source;
  Future<({String label, List<_CodeSpan> spans})?>? _highlight;

  @override
  void initState() {
    super.initState();
    _prepare();
  }

  @override
  void didUpdateWidget(covariant AgentWorkspaceSource oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.source != widget.source ||
        oldWidget.fileName != widget.fileName ||
        oldWidget.languageHint != widget.languageHint) {
      _prepare();
    }
  }

  void _prepare() {
    _source = truncateWorkspaceText(widget.source, _previewLimit);
    _highlight = widget.fileName == null && widget.languageHint == null
        ? null
        : _readSyntax();
  }

  Future<({String label, List<_CodeSpan> spans})?> _readSyntax() async {
    final source = _source;
    try {
      final result = await _channel.invokeMapMethod<String, Object?>(
        'highlight',
        {
          'source': source.length <= _highlightLimit ? source : null,
          'fileName': widget.fileName ?? '',
          'languageHint': widget.languageHint,
        },
      );
      if (result?['label'] case final String label) {
        final spans = <_CodeSpan>[];
        final raw = result?['spans'];
        var offset = 0;
        if (source.length <= _highlightLimit &&
            raw is List &&
            raw.length <= 20000) {
          for (final entry in raw) {
            if (entry case [final num end, final String scopes]
                when end.isFinite &&
                    end == end.toInt() &&
                    end > offset &&
                    end <= source.length) {
              offset = end.toInt();
              spans.add((end: offset, scopes: scopes));
            } else {
              break;
            }
          }
          if (offset == source.length && spans.length == raw.length) {
            return (label: label, spans: spans);
          }
        }
        return (label: label, spans: const <_CodeSpan>[]);
      }
    } on Exception {
      // The original source stays usable when syntax highlighting is unavailable.
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    if (_highlight == null) {
      return SingleChildScrollView(
        padding: widget.framed ? const EdgeInsets.all(16) : EdgeInsets.zero,
        child: SelectableText(
          _source.length == widget.source.length
              ? _source
              : '$_source\n… 预览已截断',
          style: kb.monoTextStyle(fontSize: 12.5, height: 1.65, color: kb.fg),
        ),
      );
    }
    return FutureBuilder(
      key: ObjectKey(_highlight),
      future: _highlight,
      builder: (context, snapshot) {
        final theme = Theme.of(context);
        final style = kb.monoTextStyle(
          fontSize: 12.5,
          height: 1.7,
          color: kb.fg,
        );
        final spans = snapshot.data?.spans ?? const <_CodeSpan>[];
        final truncated = _source.length < widget.source.length;
        var offset = 0;
        final segments = <TextSpan>[];
        for (final span in spans) {
          segments.add(
            TextSpan(
              text: _source.substring(offset, span.end),
              style: _tokenStyle(theme, span.scopes),
            ),
          );
          offset = span.end;
        }
        final code = spans.isEmpty
            ? SelectableText(_source, style: style)
            : SelectableText.rich(TextSpan(style: style, children: segments));
        final scroller = SingleChildScrollView(
          padding: EdgeInsets.all(widget.framed ? 16 : 12),
          child: SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: code,
          ),
        );
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Container(
              padding: widget.framed
                  ? const EdgeInsets.symmetric(horizontal: 14, vertical: 7)
                  : const EdgeInsets.only(bottom: 8),
              decoration: widget.framed
                  ? BoxDecoration(
                      color: kb.panel,
                      border: Border(bottom: BorderSide(color: kb.line)),
                    )
                  : null,
              child: Wrap(
                spacing: 10,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  Text(
                    snapshot.data?.label ?? '纯文本',
                    style: kb.monoTextStyle(
                      fontSize: 11.5,
                      fontWeight: FontWeight.w500,
                      color: kb.fgMuted,
                    ),
                  ),
                  if (truncated)
                    Text(
                      '预览显示前 ${_source.length} 个字符，下载可获得完整文件',
                      style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgFaint),
                    ),
                ],
              ),
            ),
            Expanded(
              child: widget.framed
                  ? ColoredBox(color: kb.surface, child: scroller)
                  : DecoratedBox(
                      decoration: BoxDecoration(
                        color: kb.surface,
                        border: Border.all(color: kb.line),
                        borderRadius: kb.borderRadiusCard,
                      ),
                      child: scroller,
                    ),
            ),
          ],
        );
      },
    );
  }
}

TextStyle? _tokenStyle(ThemeData theme, String scopes) {
  if (scopes.isEmpty) return null;
  final names = scopes.split(' ');
  final dark = theme.brightness == Brightness.dark;
  // Code token colors follow packages/ui/src/kit/theme.css.
  Color pair(int light, int night) => Color(dark ? night : light);
  Color? color;
  for (final name in names.reversed) {
    color = switch (name) {
      'hljs-keyword' || 'hljs-selector-tag' => pair(0xff7945a0, 0xffc8a4ed),
      'hljs-string' ||
      'hljs-regexp' ||
      'hljs-template-tag' => pair(0xff326b46, 0xff7cc4a0),
      'hljs-number' ||
      'hljs-literal' ||
      'hljs-symbol' ||
      'hljs-bullet' => pair(0xff975112, 0xfff5a35c),
      'hljs-title' when names.contains('class_') => pair(
        0xff7945a0,
        0xffc8a4ed,
      ),
      'hljs-title' ||
      'hljs-section' ||
      'hljs-link' => pair(0xff245ea8, 0xff91bcf5),
      'hljs-type' ||
      'hljs-built_in' ||
      'hljs-meta' => pair(0xff7945a0, 0xffc8a4ed),
      'hljs-attr' ||
      'hljs-attribute' ||
      'hljs-variable' ||
      'hljs-template-variable' ||
      'hljs-selector-class' ||
      'hljs-selector-id' ||
      'hljs-name' => pair(0xffa52f36, 0xfff28b82),
      'hljs-comment' ||
      'hljs-quote' ||
      'hljs-operator' ||
      'hljs-punctuation' => theme.colorScheme.onSurfaceVariant,
      _ => null,
    };
    if (color != null) break;
  }
  return TextStyle(
    color: color,
    fontStyle:
        names.any(
          const {'hljs-comment', 'hljs-quote', 'hljs-emphasis'}.contains,
        )
        ? FontStyle.italic
        : null,
    fontWeight: names.contains('hljs-strong') ? FontWeight.bold : null,
    decoration: names.contains('hljs-link') ? TextDecoration.underline : null,
    backgroundColor: names.contains('hljs-addition')
        ? pair(0xffeaf3ee, 0xff1b2c23)
        : names.contains('hljs-deletion')
        ? pair(0xfffbece9, 0xff321f1c)
        : null,
  );
}

class AgentWorkspaceMarkdown extends StatefulWidget {
  const AgentWorkspaceMarkdown({
    super.key,
    required this.source,
    this.showSource,
    this.onShowSourceChanged,
    this.framed = false,
  });

  final String source;
  final bool? showSource;
  final ValueChanged<bool>? onShowSourceChanged;
  final bool framed;

  @override
  State<AgentWorkspaceMarkdown> createState() => _AgentWorkspaceMarkdownState();
}

class _AgentWorkspaceMarkdownState extends State<AgentWorkspaceMarkdown> {
  bool _showSource = false;

  bool get _isShowingSource => widget.showSource ?? _showSource;

  void _setShowSource(bool value) {
    if (widget.onShowSourceChanged case final callback?) {
      callback(value);
    } else {
      setState(() => _showSource = value);
    }
  }

  static final _imageSyntax = RegExp(
    r'!\[([^\]]*)\]\(([^)\s]+(?:\s+"[^"]*")?)\)',
  );

  /// Replaces Markdown image syntax outside fenced code blocks with offline
  /// alt-text placeholders so external URLs never fetch over the network.
  String _offlineMarkdown(String input) {
    final lines = input.split('\n');
    var inFence = false;
    final out = <String>[];
    for (final line in lines) {
      if (RegExp(r'^\s*(```|~~~)').hasMatch(line)) {
        inFence = !inFence;
        out.add(line);
        continue;
      }
      if (inFence) {
        out.add(line);
        continue;
      }
      out.add(
        line.replaceAllMapped(_imageSyntax, (match) {
          final alt = (match.group(1) ?? '').trim();
          return '[图片：${alt.isNotEmpty ? alt : '未内联'}]';
        }),
      );
    }
    return out.join('\n');
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final markdown = truncateWorkspaceText(widget.source, _previewLimit);
    final controlled = widget.showSource != null;
    final truncated =
        !_isShowingSource && markdown.length < widget.source.length;
    final showTopBar = !controlled || truncated;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (showTopBar)
          Container(
            padding: widget.framed
                ? const EdgeInsets.symmetric(horizontal: 14, vertical: 7)
                : const EdgeInsets.only(bottom: 8),
            decoration: widget.framed
                ? BoxDecoration(
                    color: kb.panel,
                    border: Border(bottom: BorderSide(color: kb.line)),
                  )
                : null,
            child: Wrap(
              spacing: 12,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                if (!controlled)
                  AgentWorkspacePreviewMode(
                    label: 'Markdown 显示方式',
                    primary: '预览',
                    showSource: _isShowingSource,
                    onChanged: _setShowSource,
                  ),
                if (truncated)
                  Text(
                    '内容较长，仅显示开头部分',
                    style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                  ),
              ],
            ),
          ),
        Expanded(
          child: _isShowingSource
              ? AgentWorkspaceSource(
                  source: widget.source,
                  languageHint: 'markdown',
                  framed: widget.framed,
                )
              : SelectionArea(
                  child: SingleChildScrollView(
                    padding: widget.framed
                        ? const EdgeInsets.symmetric(
                            horizontal: 20,
                            vertical: 18,
                          )
                        : const EdgeInsets.only(bottom: 12),
                    child: AgentMarkdownView(
                      data: _offlineMarkdown(markdown),
                      compact: true,
                      allowMailto: true,
                      onLinkLaunchFailed: () {
                        if (!mounted) return;
                        ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(content: Text('无法打开链接，请复制地址。')),
                        );
                      },
                    ),
                  ),
                ),
        ),
      ],
    );
  }
}
