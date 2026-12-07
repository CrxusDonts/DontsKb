import 'dart:async';

// Shares Flutter Material primitives with workspace widgets.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:val_highlight/val_highlight.dart'
    show HighlightResult, Scopes, Style, ValTheme;

import '../../../ui/core/ui_core.dart';
import '../agent_workspace_syntax.dart';
import 'inline_widget_block.dart';
import 'mermaid_block.dart';
import 'rich_block_schema.dart';
import 'rich_block_view.dart';

const Set<String> _defaultWrapLanguages = <String>{
  '',
  'markdown',
  'md',
  'text',
  'txt',
  'plaintext',
  'plain',
  'prompt',
};

/// Semantic alert variants supported in both Agent Chat and Document Callout blocks.
enum AgentCalloutKind { note, tip, warning }

class AgentCalloutAlert {
  const AgentCalloutAlert({required this.kind, required this.body});

  final AgentCalloutKind kind;
  final String body;
}

final RegExp _alertPrefixPattern = RegExp(
  r'^\s*\[!(NOTE|TIP|WARNING|IMPORTANT|CAUTION)\](?:\s+|$)',
  caseSensitive: false,
);

/// Parses a GitHub-style blockquote alert marker (`[!NOTE]`, `[!TIP]`,
/// `[!WARNING]`, `[!IMPORTANT]`, `[!CAUTION]`) from [rawText], returning `null`
/// for ordinary blockquotes.
AgentCalloutAlert? parseCalloutAlert(String rawText) {
  final match = _alertPrefixPattern.firstMatch(rawText);
  if (match == null) return null;
  final marker = match.group(1)!.toUpperCase();
  final kind = switch (marker) {
    'TIP' || 'IMPORTANT' => AgentCalloutKind.tip,
    'WARNING' || 'CAUTION' => AgentCalloutKind.warning,
    _ => AgentCalloutKind.note,
  };
  final body = rawText.substring(match.end).trimLeft();
  return AgentCalloutAlert(kind: kind, body: body);
}

/// Native callout card aligned with Web `MarkdownBlockquote` and Document
/// `callout` blocks.
class AgentCalloutCard extends StatelessWidget {
  const AgentCalloutCard({super.key, required this.kind, this.body, this.child})
    : assert(body != null || child != null);

  final AgentCalloutKind kind;
  final String? body;
  final Widget? child;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final (label, icon, accentColor, bgColor, borderColor) = switch (kind) {
      AgentCalloutKind.warning => (
        '注意',
        LucideIcons.triangleAlert,
        kb.warning,
        kb.warningTint,
        kb.warning.withValues(alpha: 0.35),
      ),
      AgentCalloutKind.tip => (
        '建议',
        LucideIcons.sparkles,
        kb.amber,
        kb.accentSoft,
        kb.amber.withValues(alpha: 0.28),
      ),
      AgentCalloutKind.note => (
        '说明',
        LucideIcons.info,
        kb.fgMuted,
        kb.well.withValues(alpha: 0.65),
        kb.hairline,
      ),
    };
    final bodyStyle = kb.uiTextStyle(
      fontSize: 13.5,
      height: 1.65,
      color: kb.fg,
    );
    final trimmedBody = body?.trim();

    return Container(
      margin: const EdgeInsets.symmetric(vertical: 8),
      decoration: BoxDecoration(
        color: bgColor,
        borderRadius: kb.borderRadiusTile,
        border: Border.all(color: borderColor, width: 0.5),
      ),
      clipBehavior: Clip.antiAlias,
      child: Container(
        padding: const EdgeInsets.fromLTRB(12, 10, 14, 12),
        decoration: BoxDecoration(
          border: Border(left: BorderSide(color: accentColor, width: 2.5)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            Row(
              children: <Widget>[
                Icon(icon, size: 14, color: accentColor),
                const SizedBox(width: 6),
                Text(
                  label,
                  style: kb.uiTextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: accentColor,
                  ),
                ),
              ],
            ),
            if (child != null) ...<Widget>[
              const SizedBox(height: 6),
              DefaultTextStyle.merge(style: bodyStyle, child: child!),
            ] else if (trimmedBody != null &&
                trimmedBody.isNotEmpty) ...<Widget>[
              const SizedBox(height: 6),
              SelectableText(trimmedBody, style: bodyStyle),
            ],
          ],
        ),
      ),
    );
  }
}

/// Builds the Native Light/Dark [ValTheme] mapped 1:1 from [KbTokens] syntax
/// colors so code blocks stay WCAG AA readable across both themes.
ValTheme nativeCodeSyntaxTheme(KbTokens kb) {
  final isDark = kb.brightness == Brightness.dark;
  return ValTheme(
    name: isDark ? 'dontskb-native-dark' : 'dontskb-native-light',
    dark: isDark,
    root: Style(color: kb.codeFg.toARGB32(), background: kb.codeBg.toARGB32()),
    styles: <String, Style>{
      Scopes.comment: Style(color: kb.codeMuted.toARGB32(), italic: true),
      Scopes.commentDoc: Style(color: kb.codeMuted.toARGB32(), italic: true),
      Scopes.quote: Style(color: kb.codeMuted.toARGB32(), italic: true),
      Scopes.operator: Style(color: kb.codeMuted.toARGB32()),
      Scopes.punctuation: Style(color: kb.codeMuted.toARGB32()),
      Scopes.keyword: Style(color: kb.codeKeyword.toARGB32()),
      Scopes.tag: Style(color: kb.codeKeyword.toARGB32()),
      Scopes.variableLanguage: Style(
        color: kb.codeKeyword.toARGB32(),
        italic: true,
      ),
      Scopes.string: Style(color: kb.codeString.toARGB32()),
      Scopes.stringEscape: Style(color: kb.codeNumber.toARGB32()),
      Scopes.regexp: Style(color: kb.codeString.toARGB32()),
      Scopes.code: Style(color: kb.codeString.toARGB32()),
      Scopes.number: Style(color: kb.codeNumber.toARGB32()),
      Scopes.literal: Style(color: kb.codeNumber.toARGB32()),
      Scopes.function: Style(color: kb.codeFunction.toARGB32()),
      Scopes.heading: Style(color: kb.codeFunction.toARGB32(), bold: true),
      Scopes.link: Style(color: kb.codeFunction.toARGB32(), underline: true),
      Scopes.type: Style(color: kb.codeType.toARGB32()),
      Scopes.typeBuiltin: Style(color: kb.codeType.toARGB32()),
      Scopes.meta: Style(color: kb.codeType.toARGB32()),
      Scopes.property: Style(color: kb.codeProperty.toARGB32()),
      Scopes.attribute: Style(color: kb.codeProperty.toARGB32()),
      Scopes.variable: Style(color: kb.codeProperty.toARGB32()),
      Scopes.interpolation: Style(color: kb.codeFg.toARGB32()),
      Scopes.emphasis: const Style(italic: true),
      Scopes.strong: const Style(bold: true),
      Scopes.addition: Style(
        color: kb.codeFg.toARGB32(),
        background: kb.successTint.toARGB32(),
      ),
      Scopes.deletion: Style(
        color: kb.codeFg.toARGB32(),
        background: kb.dangerTint.toARGB32(),
      ),
      Scopes.invalid: Style(color: kb.danger.toARGB32(), underline: true),
    },
  );
}

TextStyle _syntaxTokenStyle(Style style) => TextStyle(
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

/// Native fenced-code and structured visual block widget matching Web's
/// `MarkdownCodeBlock`:
/// - `dontskb-chart` / `dontskb-metrics` / `dontskb-timeline` / `dontskb-tabs`
///   render interactive native views with `视图 / 源码` toggle and streaming fallback.
/// - Prose blocks (`markdown`, `md`, `text`, `txt`, empty, etc.) use calm reading
///   surfaces and soft-wrap by default.
/// - Programming code blocks use Light/Dark theme-adaptive Native surfaces
///   (`codeBg` / `codeHead`) with `val_highlight` syntax highlighting,
///   horizontal scroll by default, and an interactive `自动换行` toggle.
class AgentRichCodeBlock extends StatefulWidget {
  const AgentRichCodeBlock({
    super.key,
    required this.language,
    required this.code,
    this.closed = true,
    this.streaming = false,
  });

  final String language;
  final String code;
  final bool closed;
  final bool streaming;

  @override
  State<AgentRichCodeBlock> createState() => _AgentRichCodeBlockState();
}

class _AgentRichCodeBlockState extends State<AgentRichCodeBlock> {
  bool _copied = false;
  late bool _wrapped;
  bool _userToggledWrap = false;
  bool _showSource = false;
  Timer? _copiedResetTimer;
  Future<WorkspaceSyntax>? _highlight;
  HighlightResult? _cachedTokens;
  Color? _cachedCodeFg;
  Color? _cachedCodeKeyword;
  List<TextSpan>? _cachedSpans;

  String get _normalizedLang => widget.language.trim().toLowerCase();
  bool get _isWidget => _normalizedLang == 'dontskb-widget';
  bool get _isRichBlock => isDontskbRichBlockLanguage(_normalizedLang);
  bool get _isMermaid => _normalizedLang == 'mermaid';
  bool get _isVisualBlock => _isRichBlock || _isMermaid;
  bool get _isProse => _defaultWrapLanguages.contains(_normalizedLang);
  bool get _isStreamingIncomplete => !widget.closed || widget.streaming;
  bool get _shouldHighlight =>
      !_isWidget &&
      !_isProse &&
      _normalizedLang.isNotEmpty &&
      widget.code.isNotEmpty &&
      !_isStreamingIncomplete &&
      (!_isVisualBlock || _showSource);

  @override
  void initState() {
    super.initState();
    _wrapped = _isProse;
    _prepareHighlight();
  }

  @override
  void didUpdateWidget(covariant AgentRichCodeBlock oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.language != widget.language && !_userToggledWrap) {
      _wrapped = _isProse;
    }
    if (oldWidget.code != widget.code ||
        oldWidget.language != widget.language ||
        oldWidget.closed != widget.closed ||
        oldWidget.streaming != widget.streaming) {
      _prepareHighlight();
    }
  }

  void _prepareHighlight() {
    _cachedTokens = null;
    _cachedSpans = null;
    _highlight = _shouldHighlight
        ? workspaceSyntax(widget.code, '', _normalizedLang)
        : null;
  }

  List<TextSpan> _spansFor(HighlightResult result, KbTokens kb) {
    if (identical(_cachedTokens, result) &&
        _cachedCodeFg == kb.codeFg &&
        _cachedCodeKeyword == kb.codeKeyword &&
        _cachedSpans != null) {
      return _cachedSpans!;
    }
    final palette = nativeCodeSyntaxTheme(kb);
    final styles = palette
        .resolve(result.scopes)
        .map(_syntaxTokenStyle)
        .toList();
    final spans = <TextSpan>[
      for (var i = 0; i < result.tokenCount; i++)
        TextSpan(
          text: widget.code.substring(result.tokenStart(i), result.tokenEnd(i)),
          style: styles[result.tokenStack(i)],
        ),
    ];
    _cachedTokens = result;
    _cachedCodeFg = kb.codeFg;
    _cachedCodeKeyword = kb.codeKeyword;
    _cachedSpans = spans;
    return spans;
  }

  @override
  void dispose() {
    _copiedResetTimer?.cancel();
    super.dispose();
  }

  Future<void> _copy() async {
    try {
      await Clipboard.setData(ClipboardData(text: widget.code));
      if (!mounted) return;
      _copiedResetTimer?.cancel();
      setState(() => _copied = true);
      _copiedResetTimer = Timer(const Duration(seconds: 2), () {
        if (mounted) setState(() => _copied = false);
      });
    } on PlatformException {
      // Clipboard errors stay silent inside passive code blocks.
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_isWidget) {
      return AgentInlineWidgetBlock(
        code: widget.code,
        isStreaming: _isStreamingIncomplete,
      );
    }
    final kb = context.kb;
    final headerLabel = _isMermaid
        ? 'Mermaid 图表'
        : _isRichBlock
        ? richBlockKindLabel(_normalizedLang)
        : (_normalizedLang.isEmpty ? '纯文本' : widget.language.trim());
    final headerIcon = _isMermaid
        ? LucideIcons.gitBranch
        : _normalizedLang == 'dontskb-mindmap'
        ? LucideIcons.network
        : _isRichBlock
        ? LucideIcons.layoutGrid
        : (_isProse ? LucideIcons.fileText : LucideIcons.code2);

    final isCodeSurface = !_isVisualBlock && !_isProse;
    final containerColor = isCodeSurface ? kb.codeBg : kb.readingSurfaceSolid;
    final headerColor = isCodeSurface
        ? kb.codeHead
        : kb.well.withValues(alpha: 0.55);
    final headerIconColor = isCodeSurface ? kb.codeMuted : kb.fgFaint;
    final headerLabelColor = isCodeSurface ? kb.codeFg : kb.fgMuted;

    return Container(
      margin: const EdgeInsets.symmetric(vertical: 10),
      decoration: BoxDecoration(
        color: containerColor,
        borderRadius: kb.borderRadiusTile,
        border: Border.all(color: kb.hairline, width: 0.5),
        boxShadow: _isVisualBlock ? kb.shadowGlass : null,
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
            decoration: BoxDecoration(
              color: headerColor,
              border: Border(
                bottom: BorderSide(color: kb.hairline, width: 0.5),
              ),
            ),
            child: Row(
              children: <Widget>[
                Icon(headerIcon, size: 13.5, color: headerIconColor),
                const SizedBox(width: 6),
                Flexible(
                  child: Text(
                    headerLabel,
                    overflow: TextOverflow.ellipsis,
                    style: kb.monoTextStyle(
                      fontSize: 11.5,
                      fontWeight: FontWeight.w500,
                      color: headerLabelColor,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                if (_isVisualBlock)
                  _HeaderActionButton(
                    icon: _showSource ? LucideIcons.eye : LucideIcons.code2,
                    label: _showSource ? '视图' : '源码',
                    active: _showSource,
                    codeSurface: false,
                    onTap: () => setState(() {
                      _showSource = !_showSource;
                      _prepareHighlight();
                    }),
                  )
                else
                  _HeaderActionButton(
                    icon: LucideIcons.wrapText,
                    label: '自动换行',
                    active: _wrapped,
                    codeSurface: isCodeSurface,
                    onTap: () => setState(() {
                      _userToggledWrap = true;
                      _wrapped = !_wrapped;
                    }),
                  ),
                const SizedBox(width: 4),
                _HeaderActionButton(
                  icon: _copied ? LucideIcons.check : LucideIcons.copy,
                  label: _copied ? '已复制' : '复制',
                  success: _copied,
                  codeSurface: isCodeSurface,
                  onTap: _copy,
                ),
              ],
            ),
          ),
          if (!_showSource && _isMermaid)
            Padding(
              padding: const EdgeInsets.all(14),
              child: RichMermaidBlock(
                source: widget.code,
                streaming: _isStreamingIncomplete,
              ),
            )
          else if (!_showSource && _isRichBlock)
            Padding(
              padding: const EdgeInsets.all(14),
              child: RichBlockView(
                language: _normalizedLang,
                source: widget.code,
                streaming: _isStreamingIncomplete,
              ),
            )
          else
            Container(
              color: _isVisualBlock ? kb.codeBg : null,
              padding: const EdgeInsets.all(14),
              child: _buildSourceBody(context),
            ),
        ],
      ),
    );
  }

  Widget _buildSourceBody(BuildContext context) {
    final kb = context.kb;
    final style = _isProse && !_isVisualBlock
        ? kb.uiTextStyle(fontSize: 13.5, height: 1.72, color: kb.fg)
        : kb.monoTextStyle(fontSize: 13, height: 1.68, color: kb.codeFg);

    Widget wrapScroller(Widget content) {
      if (_wrapped && !_isVisualBlock) return content;
      return SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: content,
      );
    }

    if (_highlight == null) {
      return wrapScroller(SelectableText(widget.code, style: style));
    }

    return FutureBuilder<WorkspaceSyntax>(
      key: ObjectKey(_highlight),
      future: _highlight,
      builder: (context, snapshot) {
        final tokens = snapshot.data?.tokens;
        final textWidget = tokens == null
            ? SelectableText(widget.code, style: style)
            : SelectableText.rich(
                TextSpan(style: style, children: _spansFor(tokens, kb)),
              );
        return wrapScroller(textWidget);
      },
    );
  }
}

class _HeaderActionButton extends StatefulWidget {
  const _HeaderActionButton({
    required this.icon,
    required this.label,
    required this.onTap,
    this.active = false,
    this.success = false,
    this.codeSurface = false,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;
  final bool active;
  final bool success;
  final bool codeSurface;

  @override
  State<_HeaderActionButton> createState() => _HeaderActionButtonState();
}

class _HeaderActionButtonState extends State<_HeaderActionButton> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final baseFg = widget.codeSurface ? kb.codeMuted : kb.fgMuted;
    final strongFg = widget.codeSurface ? kb.codeFg : kb.fg;
    final bg = widget.success
        ? kb.successTint
        : widget.active
        ? (widget.codeSurface ? kb.accentSoft : kb.well)
        : (_hovered ? kb.hover : Colors.transparent);
    final fg = widget.success
        ? kb.success
        : widget.active
        ? (widget.codeSurface ? kb.accentFg : kb.amber)
        : (_hovered ? strongFg : baseFg);

    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3.5),
          decoration: BoxDecoration(
            color: bg,
            borderRadius: kb.borderRadiusFull,
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Icon(widget.icon, size: 12.5, color: fg),
              const SizedBox(width: 4),
              Text(
                widget.label,
                style: kb.uiTextStyle(
                  fontSize: 11.5,
                  fontWeight: widget.active || widget.success
                      ? FontWeight.w600
                      : FontWeight.w500,
                  color: fg,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
