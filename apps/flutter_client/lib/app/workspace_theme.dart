// Shares Flutter Material types with MaterialApp.router and existing features.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:gpt_markdown/gpt_markdown.dart';

import '../ui/core/kb_tokens.dart';

export 'workspace_material_theme.dart';
export 'workspace_shad_theme.dart';

/// Native typography, Light/Dark adaptive code styling & rationed amber accent
/// theme for `GptMarkdown`.
GptMarkdownThemeData kbGptMarkdownTheme(KbTokens tokens) =>
    GptMarkdownThemeData(
      brightness: tokens.brightness,
      highlightColor: tokens.accentSoft,
      inlineCode: InlineCodeStyle(
        fontFamily: tokens.fontMono,
        fontFamilyFallback: tokens.fontMonoFallback,
        color: tokens.accentFg,
        backgroundColor: tokens.well,
        borderColor: tokens.hairline,
        borderWidth: 0.5,
        borderRadius: Radius.circular(tokens.radiusRibbon),
      ),
      styleSheet: GptMarkdownStyleSheet(
        codeBlock: CodeBlockStyle(
          backgroundColor: tokens.codeBg,
          borderColor: tokens.hairline,
          borderWidth: 0.5,
          borderRadius: Radius.circular(tokens.radiusTile),
          fontFamily: tokens.fontMono,
          textColor: tokens.codeFg,
          languageStyle: tokens.monoTextStyle(
            fontSize: 11.5,
            fontWeight: FontWeight.w500,
            color: tokens.codeMuted,
          ),
        ),
      ),
      h1: tokens.uiTextStyle(
        fontSize: 19,
        fontWeight: FontWeight.w600,
        height: 1.38,
        letterSpacing: -0.2,
        color: tokens.ink,
      ),
      h2: tokens.uiTextStyle(
        fontSize: 16.5,
        fontWeight: FontWeight.w600,
        height: 1.4,
        letterSpacing: -0.1,
        color: tokens.ink,
      ),
      h3: tokens.uiTextStyle(
        fontSize: 15,
        fontWeight: FontWeight.w600,
        height: 1.42,
        color: tokens.ink,
      ),
      h4: tokens.uiTextStyle(
        fontSize: 14,
        fontWeight: FontWeight.w600,
        height: 1.45,
        color: tokens.ink,
      ),
      h5: tokens.uiTextStyle(
        fontSize: 13.5,
        fontWeight: FontWeight.w600,
        height: 1.45,
        color: tokens.ink,
      ),
      h6: tokens.uiTextStyle(
        fontSize: 13,
        fontWeight: FontWeight.w600,
        height: 1.45,
        color: tokens.ink2,
      ),
      autoAddDividerLineAfterH1: false,
      hrLineThickness: 0.5,
      hrLineColor: tokens.hairline,
      linkColor: tokens.amber,
      linkHoverColor: tokens.accentFg,
    );
