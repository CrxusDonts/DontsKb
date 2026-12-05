import 'dart:io';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/account_preferences.dart';
import '../../platform/android_updater_bridge.dart';
import '../../ui/core/ui_core.dart';
import 'android_update_card.dart';
import 'settings_ui_helpers.dart';

class GeneralSettingsSection extends StatelessWidget {
  const GeneralSettingsSection({
    super.key,
    required this.preferences,
    required this.androidUpdateKey,
    this.androidUpdaterBridge,
    this.androidUpdateVersion,
  });

  final AccountPreferences preferences;
  final GlobalKey androidUpdateKey;
  final AndroidUpdaterBridge? androidUpdaterBridge;
  final String? androidUpdateVersion;

  Widget _preferenceRow({
    required String label,
    required String description,
    required String field,
    required Map<String, String> choices,
    required Map<String, dynamic> values,
  }) => SettingsRow(
    title: label,
    description: description,
    trailing: KbSegmentedControl<String>(
      value: values[field] as String,
      fontSize: 12.5,
      itemPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4.5),
      options: [
        for (final entry in choices.entries)
          KbSegmentedOption(value: entry.key, label: entry.value),
      ],
      onChanged: (value) => preferences.update(field, value),
    ),
  );

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        const SettingsSectionHeader(
          title: '通用',
          description: '外观偏好会自动保存，并在其他设备上恢复。',
        ),
        ListenableBuilder(
          listenable: preferences,
          builder: (context, _) {
            final kb = context.kb;
            final values = preferences.values;
            final (statusLabel, statusTone) = switch (preferences.status) {
              AccountPreferencesStatus.reading => (
                '正在读取账号偏好…',
                KbStatusTone.neutral,
              ),
              AccountPreferencesStatus.saving => ('保存中…', KbStatusTone.primary),
              AccountPreferencesStatus.saved => ('已保存', KbStatusTone.success),
              AccountPreferencesStatus.failed => (
                preferences.hasPendingEdits ? '保存失败' : '读取失败',
                KbStatusTone.danger,
              ),
            };
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                if (values == null &&
                    preferences.status == AccountPreferencesStatus.reading)
                  const KbSkeleton(
                    enabled: true,
                    child: SettingsGroup(
                      title: '外观与阅读',
                      children: <Widget>[
                        SettingsRow(
                          title: '外观',
                          description: '切换浅色、深色或跟随系统',
                          trailing: SizedBox(width: 148, height: 28),
                        ),
                        SettingsRow(
                          title: '文章字体',
                          description: '正文阅读与编辑默认字体',
                          trailing: SizedBox(width: 112, height: 28),
                        ),
                        SettingsRow(
                          title: '文章宽度',
                          description: '文档阅读区行宽',
                          trailing: SizedBox(width: 96, height: 28),
                        ),
                      ],
                    ),
                  )
                else if (values != null)
                  SettingsGroup(
                    title: '外观与阅读',
                    children: <Widget>[
                      SettingsRow(
                        title: '外观',
                        description: '纯净浅色、黑曜深色或跟随系统',
                        expandedChild: _ThemeThumbnailPicker(
                          value: values['theme'] as String,
                          onChanged: (value) =>
                              preferences.update('theme', value),
                        ),
                      ),
                      SettingsRow(
                        title: '文章字体',
                        description: '控制正文编辑与阅读的字体风格',
                        trailing: KbSegmentedControl<String>(
                          value: values['documentFont'] as String,
                          fontSize: 12.5,
                          itemPadding: const EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: 4.5,
                          ),
                          options: const [
                            KbSegmentedOption(value: 'sans', label: '无衬线'),
                            KbSegmentedOption(value: 'serif', label: '衬线'),
                          ],
                          onChanged: (value) =>
                              preferences.update('documentFont', value),
                        ),
                        expandedChild: _ReadingFontSpecimen(
                          serif: values['documentFont'] == 'serif',
                        ),
                      ),
                      _preferenceRow(
                        label: '文章宽度',
                        description: '标准 680px 行宽或更宽的编辑区域',
                        field: 'documentWidth',
                        choices: const <String, String>{
                          'standard': '标准',
                          'wide': '宽',
                        },
                        values: values,
                      ),
                    ],
                  ),
                if (preferences.status == AccountPreferencesStatus.saving ||
                    preferences.status == AccountPreferencesStatus.failed ||
                    preferences.error != null)
                  Semantics(
                    liveRegion: true,
                    child: Padding(
                      padding: const EdgeInsets.only(top: 2),
                      child: Wrap(
                        spacing: 8,
                        runSpacing: 6,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: <Widget>[
                          if (preferences.status ==
                              AccountPreferencesStatus.saving)
                            KbLoadingStatus(
                              statusLabel,
                              style: kb.uiTextStyle(
                                fontSize: 12,
                                color: kb.fgMuted,
                              ),
                            )
                          else
                            KbStatusPill(
                              label: statusLabel,
                              tone: statusTone,
                              showDot: false,
                            ),
                          if (preferences.error
                              case final message?) ...<Widget>[
                            Text(
                              message,
                              style: kb.uiTextStyle(
                                fontSize: 12,
                                color: kb.danger,
                              ),
                            ),
                            ShadButton.outline(
                              size: ShadButtonSize.sm,
                              onPressed: preferences.retry,
                              child: const Text('重试'),
                            ),
                          ],
                        ],
                      ),
                    ),
                  )
                else
                  Semantics(
                    liveRegion: true,
                    label: '账号偏好已保存',
                    child: const SizedBox.shrink(),
                  ),
                if (Platform.isAndroid ||
                    androidUpdaterBridge != null) ...<Widget>[
                  const SizedBox(height: 16),
                  KeyedSubtree(
                    key: androidUpdateKey,
                    child: AndroidUpdateCard(
                      key: ValueKey(androidUpdateVersion),
                      bridge: androidUpdaterBridge,
                    ),
                  ),
                ] else if (Platform.isMacOS) ...<Widget>[
                  const SizedBox(height: 16),
                  SettingsGroup(
                    title: '应用更新',
                    children: <Widget>[
                      SettingsRow(
                        title: 'macOS 更新',
                        description: '正式版会自动检查更新，发现新版本后由你确认安装。',
                        trailing: ShadButton.outline(
                          size: ShadButtonSize.sm,
                          onPressed: () =>
                              const MethodChannel('dontskb/lifecycle')
                                  .invokeMethod<void>('checkForUpdates'),
                          child: const Text('检查更新'),
                        ),
                      ),
                    ],
                  ),
                ],
              ],
            );
          },
        ),
      ],
    );
  }
}

class _ThemeThumbnailPicker extends StatelessWidget {
  const _ThemeThumbnailPicker({required this.value, required this.onChanged});

  final String value;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: <Widget>[
        for (final (id, label) in const [
          ('system', '跟随系统'),
          ('light', '浅色'),
          ('dark', '深色'),
        ]) ...<Widget>[
          if (id != 'system') const SizedBox(width: 10),
          Expanded(
            child: _ThemeThumbnailCard(
              mode: id,
              label: label,
              selected: value == id,
              onTap: () => onChanged(id),
            ),
          ),
        ],
      ],
    );
  }
}

class _ThemeThumbnailCard extends StatefulWidget {
  const _ThemeThumbnailCard({
    required this.mode,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String mode;
  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  State<_ThemeThumbnailCard> createState() => _ThemeThumbnailCardState();
}

class _ThemeThumbnailCardState extends State<_ThemeThumbnailCard> {
  bool _hovered = false;

  Widget _miniScene(KbTokens palette) {
    return Container(
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: <Color>[
            palette.mist,
            palette.canvas,
            palette.glow.withValues(alpha: 0.45),
          ],
        ),
      ),
      padding: const EdgeInsets.all(3),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Row(
            children: <Widget>[
              Container(
                width: 12,
                height: 2.5,
                decoration: BoxDecoration(
                  color: palette.ink.withValues(alpha: 0.25),
                  borderRadius: BorderRadius.circular(999),
                ),
              ),
              const Spacer(),
              Container(
                width: 7,
                height: 2.5,
                decoration: BoxDecoration(
                  color: palette.glow,
                  borderRadius: BorderRadius.circular(999),
                ),
              ),
            ],
          ),
          const SizedBox(height: 2),
          Expanded(
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 2),
              decoration: BoxDecoration(
                color: palette.readingSurfaceSolid,
                borderRadius: BorderRadius.circular(4),
                border: Border.all(color: palette.rimFlat, width: 0.5),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisAlignment: MainAxisAlignment.center,
                children: <Widget>[
                  Container(
                    width: 22,
                    height: 2.5,
                    decoration: BoxDecoration(
                      color: palette.ink.withValues(alpha: 0.65),
                      borderRadius: BorderRadius.circular(999),
                    ),
                  ),
                  const SizedBox(height: 2),
                  Container(
                    width: 32,
                    height: 2,
                    decoration: BoxDecoration(
                      color: palette.ink3.withValues(alpha: 0.5),
                      borderRadius: BorderRadius.circular(999),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final preview = switch (widget.mode) {
      'light' => _miniScene(KbTokens.light),
      'dark' => _miniScene(KbTokens.dark),
      _ => Row(
        children: <Widget>[
          Expanded(child: _miniScene(KbTokens.light)),
          Expanded(child: _miniScene(KbTokens.dark)),
        ],
      ),
    };

    return Semantics(
      button: true,
      selected: widget.selected,
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: widget.onTap,
          child: AnimatedContainer(
            duration: KbMotion.fastOf(context),
            curve: KbMotion.curve,
            padding: const EdgeInsets.all(4),
            decoration: BoxDecoration(
              color: widget.selected
                  ? kb.well
                  : _hovered
                  ? kb.hover
                  : Colors.transparent,
              borderRadius: kb.borderRadiusRibbon,
              border: Border.all(
                color: widget.selected ? kb.amber : kb.hairline,
                width: widget.selected ? 1.5 : 0.5,
              ),
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                ClipRRect(
                  borderRadius: BorderRadius.circular(5),
                  child: SizedBox(height: 30, child: preview),
                ),
                const SizedBox(height: 3),
                Text(
                  widget.label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: 11.5,
                    fontWeight: widget.selected
                        ? FontWeight.w600
                        : FontWeight.w500,
                    color: widget.selected ? kb.fg : kb.fgMuted,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _ReadingFontSpecimen extends StatelessWidget {
  const _ReadingFontSpecimen({required this.serif});

  final bool serif;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final style = serif
        ? kb.serifTextStyle(fontSize: 12.5, height: 1.45, color: kb.fg)
        : kb.uiTextStyle(fontSize: 12.5, height: 1.45, color: kb.fg);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(
        color: kb.well.withValues(alpha: 0.45),
        borderRadius: kb.borderRadiusRibbon,
        border: Border.all(color: kb.hairline, width: 0.5),
      ),
      child: Text(
        '长文阅读示例：字距与行高保持呼吸感，专注记录当下思考。',
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: style,
      ),
    );
  }
}
