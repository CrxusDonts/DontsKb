// Shares Flutter Material Scaffold with MaterialApp.router.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../data/session.dart';
import '../platform/window_chrome.dart';
import '../ui/core/ui_core.dart';
import 'responsive_layout.dart';
import 'workspace_shell.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({
    super.key,
    required this.session,
    this.onSuccess,
    this.embedded = false,
  });

  final SessionController session;
  final VoidCallback? onSuccess;

  /// When `true`, renders cleanly inside a modal reauthentication dialog
  /// without the outer atmospheric backdrop and titlebar drag chrome.
  final bool embedded;

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  late final _username = TextEditingController(
    text: widget.session.account?.username,
  );
  final _usernameFocus = FocusNode();
  final _password = TextEditingController();
  final _passwordFocus = FocusNode();
  bool _showPassword = false;
  String? _validationError;

  bool _isComposing(TextEditingController controller) {
    final composing = controller.value.composing;
    return composing.isValid && !composing.isCollapsed;
  }

  bool get _anyComposing => _isComposing(_username) || _isComposing(_password);

  Future<void> _submit() async {
    if (widget.session.busy || _anyComposing) return;
    final emptyUser = _username.text.trim().isEmpty;
    final emptyPass = _password.text.isEmpty;
    if (emptyUser || emptyPass) {
      setState(() {
        _validationError = emptyUser && emptyPass
            ? '请输入用户名和密码'
            : emptyUser
            ? '请输入用户名'
            : '请输入密码';
      });
      if (emptyUser) {
        _usernameFocus.requestFocus();
      } else {
        _passwordFocus.requestFocus();
      }
      return;
    }
    if (_validationError != null) {
      setState(() => _validationError = null);
    }
    await widget.session.signIn(_username.text, _password.text);
    if (mounted &&
        widget.session.account != null &&
        !widget.session.reauthenticationRequired) {
      _password.clear();
      widget.onSuccess?.call();
    }
  }

  Widget _buildCardBody(
    BuildContext context,
    KbTokens kb, {
    bool skeleton = false,
  }) {
    final session = widget.session;
    final busy = session.busy;

    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Row(
          children: <Widget>[
            Icon(LucideIcons.bookOpen, size: 22, color: kb.amber),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    'DontsApp',
                    style: kb.uiTextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.w700,
                      height: 1.2,
                      color: kb.ink,
                    ),
                  ),
                  const SizedBox(height: 1),
                  Text(
                    '你的个人工作区',
                    style: kb.uiTextStyle(
                      fontSize: 12.5,
                      height: 1.35,
                      color: kb.ink2,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
        const SizedBox(height: 16),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
          decoration: BoxDecoration(
            color: kb.well,
            borderRadius: kb.borderRadiusFull,
          ),
          child: Text(
            '连接 ${session.api.origin}',
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: kb.monoTextStyle(
              fontSize: 11.5,
              height: 1.3,
              color: kb.ink2,
            ),
          ),
        ),
        const SizedBox(height: 22),
        Text(
          '欢迎回来',
          style: kb.uiTextStyle(
            fontSize: 26,
            fontWeight: FontWeight.w700,
            height: 1.22,
            color: kb.ink,
          ),
        ),
        const SizedBox(height: 6),
        Text(
          '继续阅读、写作，整理你的想法。',
          style: kb.uiTextStyle(fontSize: 14, height: 1.5, color: kb.ink2),
        ),
        const SizedBox(height: 22),
        if (skeleton) ...<Widget>[
          _FieldLabel(kb: kb, text: '用户名'),
          const SizedBox(height: 6),
          Container(
            height: 40,
            decoration: BoxDecoration(
              color: kb.well,
              borderRadius: kb.borderRadiusFull,
            ),
          ),
          const SizedBox(height: 14),
          _FieldLabel(kb: kb, text: '密码'),
          const SizedBox(height: 6),
          Container(
            height: 40,
            decoration: BoxDecoration(
              color: kb.well,
              borderRadius: kb.borderRadiusFull,
            ),
          ),
          const SizedBox(height: 22),
          Container(
            height: 46,
            decoration: BoxDecoration(
              color: kb.well,
              borderRadius: kb.borderRadiusFull,
            ),
          ),
        ] else
          AutofillGroup(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                _FieldLabel(kb: kb, text: '用户名'),
                const SizedBox(height: 6),
                ShadInput(
                  key: const ValueKey('login-username'),
                  focusNode: _usernameFocus,
                  autofocus: true,
                  enabled: !busy,
                  controller: _username,
                  placeholder: const Text('输入用户名'),
                  autofillHints: const <String>[AutofillHints.username],
                  textInputAction: TextInputAction.next,
                  onChanged: (_) {
                    if (_validationError != null) {
                      setState(() => _validationError = null);
                    }
                  },
                  onSubmitted: (_) {
                    if (!_isComposing(_username)) {
                      _passwordFocus.requestFocus();
                    }
                  },
                ),
                const SizedBox(height: 14),
                _FieldLabel(kb: kb, text: '密码'),
                const SizedBox(height: 6),
                ShadInput(
                  key: const ValueKey('login-password'),
                  focusNode: _passwordFocus,
                  enabled: !busy,
                  controller: _password,
                  obscureText: !_showPassword,
                  placeholder: const Text('输入密码'),
                  autofillHints: const <String>[AutofillHints.password],
                  textInputAction: TextInputAction.done,
                  onChanged: (_) {
                    if (_validationError != null) {
                      setState(() => _validationError = null);
                    }
                  },
                  trailing: WorkspaceIconButton(
                    tooltip: _showPassword ? '隐藏密码' : '显示密码',
                    icon: _showPassword ? LucideIcons.eyeOff : LucideIcons.eye,
                    size: 26,
                    iconSize: 15,
                    onPressed: busy
                        ? null
                        : () => setState(() => _showPassword = !_showPassword),
                  ),
                  onSubmitted: (_) => _submit(),
                ),
                if ((_validationError ?? session.error)
                    case final error?) ...<Widget>[
                  const SizedBox(height: 14),
                  Semantics(
                    liveRegion: true,
                    child: Container(
                      key: const ValueKey('login-error'),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 14,
                        vertical: 10,
                      ),
                      decoration: BoxDecoration(
                        color: kb.dangerTint,
                        borderRadius: kb.borderRadiusTile,
                        border: Border.all(
                          color: kb.danger.withValues(alpha: 0.25),
                          width: 0.5,
                        ),
                      ),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          Padding(
                            padding: const EdgeInsets.only(top: 1),
                            child: Icon(
                              LucideIcons.circleAlert,
                              size: 15,
                              color: kb.danger,
                            ),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              error,
                              style: kb.uiTextStyle(
                                fontSize: 13,
                                height: 1.4,
                                color: kb.danger,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
                const SizedBox(height: 22),
                ShadButton(
                  key: const ValueKey('login-submit'),
                  width: double.infinity,
                  height: 48,
                  enabled: !busy,
                  onPressed: busy ? null : _submit,
                  child: KbBusyLabel(
                    busy: busy,
                    label: '登录',
                    busyLabel: '正在登录',
                    style: kb.uiTextStyle(
                      fontSize: 15.5,
                      fontWeight: FontWeight.w600,
                      color: kb.onGlow,
                    ),
                  ),
                ),
              ],
            ),
          ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final session = widget.session;
    return ListenableBuilder(
      listenable: session,
      builder: (context, _) {
        final kb = context.kb;
        final restoring = session.restoring;
        final compact = isCompactViewport(context);

        if (widget.embedded) {
          return ColoredBox(
            color: kb.readingSurfaceSolid,
            child: SingleChildScrollView(
              padding: EdgeInsets.all(compact ? 20 : 28),
              child: restoring
                  ? KbSkeleton(
                      key: const ValueKey('login-restoring-skeleton'),
                      enabled: true,
                      child: _buildCardBody(context, kb, skeleton: true),
                    )
                  : _buildCardBody(context, kb),
            ),
          );
        }

        final card = ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 384),
          child: KbGlassPanel(
            material: KbGlassMaterial.glass,
            radius: kb.radiusHeroPanel,
            padding: EdgeInsets.all(compact ? 24 : 30),
            child: restoring
                ? KbSkeleton(
                    key: const ValueKey('login-restoring-skeleton'),
                    enabled: true,
                    child: _buildCardBody(context, kb, skeleton: true),
                  )
                : _buildCardBody(context, kb),
          ),
        );

        return KbAtmosphereScaffold(
          variant: KbAtmosphereVariant.scenic,
          body: Stack(
            fit: StackFit.expand,
            children: <Widget>[
              SafeArea(
                child: Center(
                  child: SingleChildScrollView(
                    padding: EdgeInsets.symmetric(
                      horizontal: compact ? 20 : 32,
                      vertical: 24,
                    ),
                    child: card,
                  ),
                ),
              ),
              const Positioned(
                top: 0,
                left: 0,
                right: 0,
                height: kMacTitlebarHeight,
                child: WindowDragArea(child: SizedBox.expand()),
              ),
            ],
          ),
        );
      },
    );
  }

  @override
  void dispose() {
    _username.dispose();
    _usernameFocus.dispose();
    _password.dispose();
    _passwordFocus.dispose();
    super.dispose();
  }
}

class _FieldLabel extends StatelessWidget {
  const _FieldLabel({required this.kb, required this.text});

  final KbTokens kb;
  final String text;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(left: 4),
      child: Text(
        text,
        style: kb.uiTextStyle(
          fontSize: 13,
          fontWeight: FontWeight.w600,
          height: 1.3,
          color: kb.ink2,
        ),
      ),
    );
  }
}
