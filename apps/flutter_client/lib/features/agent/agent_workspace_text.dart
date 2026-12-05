// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:val_highlight/themes/dark.dart' as syntax_dark;
import 'package:val_highlight/themes/light.dart' as syntax_light;
import 'package:val_highlight/val_highlight.dart' show Style;

import '../../ui/core/ui_core.dart';
import 'agent_ui_kit.dart';
import 'agent_workspace_syntax.dart';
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
          color: kb.well,
          borderRadius: kb.borderRadiusFull,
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
            horizontal: compact ? 9 : 11,
            vertical: compact ? 3 : 4,
          ),
          decoration: BoxDecoration(
            color: selected ? kb.segmentThumb : Colors.transparent,
            borderRadius: kb.borderRadiusFull,
            boxShadow: selected ? kb.shadowSegment : null,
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
  late String _source;
  Future<WorkspaceSyntax>? _highlight;
  Object? _cachedTokens;
  Brightness? _cachedBrightness;
  List<TextSpan>? _cachedSpans;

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
    _cachedTokens = null;
    _cachedSpans = null;
    _highlight = widget.fileName == null && widget.languageHint == null
        ? null
        : workspaceSyntax(_source, widget.fileName ?? '', widget.languageHint);
  }

  List<TextSpan> _spansFor(dynamic result, Brightness brightness) {
    if (identical(_cachedTokens, result) &&
        _cachedBrightness == brightness &&
        _cachedSpans != null) {
      return _cachedSpans!;
    }
    final palette = brightness == Brightness.dark
        ? syntax_dark.darkTheme
        : syntax_light.lightTheme;
    final styles = palette.resolve(result.scopes).map(_tokenStyle).toList();
    final spans = <TextSpan>[
      for (var i = 0; i < result.tokenCount; i++)
        TextSpan(
          text: _source.substring(result.tokenStart(i), result.tokenEnd(i)),
          style: styles[result.tokenStack(i)],
        ),
    ];
    _cachedTokens = result;
    _cachedBrightness = brightness;
    _cachedSpans = spans;
    return spans;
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
        final result = snapshot.data?.tokens;
        final truncated = _source.length < widget.source.length;
        final code = result == null
            ? SelectableText(_source, style: style)
            : SelectableText.rich(
                TextSpan(
                  style: style,
                  children: _spansFor(result, theme.brightness),
                ),
              );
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
                      color: kb.well.withValues(alpha: 0.35),
                      border: Border(
                        bottom: BorderSide(color: kb.hairline, width: 0.5),
                      ),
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
                  ? ColoredBox(color: kb.readingSurfaceSolid, child: scroller)
                  : DecoratedBox(
                      decoration: BoxDecoration(
                        color: kb.readingSurfaceSolid,
                        border: Border.all(color: kb.hairline, width: 0.5),
                        borderRadius: kb.borderRadiusTile,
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

TextStyle _tokenStyle(Style style) => TextStyle(
  color: style.color == null ? null : Color(style.color!),
  backgroundColor: style.background == null ? null : Color(style.background!),
  fontWeight: style.bold == true ? FontWeight.bold : null,
  fontStyle: style.italic == true ? FontStyle.italic : null,
  decoration: style.underline == true
      ? TextDecoration.underline
      : style.strikethrough == true
      ? TextDecoration.lineThrough
      : null,
);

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
  late String _markdownSlice;
  late String _preparedMarkdown;

  bool get _isShowingSource => widget.showSource ?? _showSource;

  @override
  void initState() {
    super.initState();
    _prepare();
  }

  @override
  void didUpdateWidget(covariant AgentWorkspaceMarkdown oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.source != widget.source) _prepare();
  }

  void _prepare() {
    _markdownSlice = truncateWorkspaceText(widget.source, _previewLimit);
    _preparedMarkdown = _offlineMarkdown(_markdownSlice);
  }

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
    final controlled = widget.showSource != null;
    final truncated =
        !_isShowingSource && _markdownSlice.length < widget.source.length;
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
                    color: kb.well.withValues(alpha: 0.35),
                    border: Border(
                      bottom: BorderSide(color: kb.hairline, width: 0.5),
                    ),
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
                      data: _preparedMarkdown,
                      compact: true,
                      allowMailto: true,
                      onLinkLaunchFailed: () {
                        if (!mounted) return;
                        showKbToast(
                          context,
                          '无法打开链接，请复制地址。',
                          tone: KbStatusTone.warning,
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
