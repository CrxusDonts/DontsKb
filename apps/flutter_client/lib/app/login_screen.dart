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
  /// without the outer shell gradient and titlebar drag chrome.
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
            Container(
              width: 36,
              height: 36,
              decoration: BoxDecoration(
                color: kb.accent,
                borderRadius: kb.borderRadiusControl,
              ),
              alignment: Alignment.center,
              child: Icon(LucideIcons.bookOpen, size: 18, color: kb.onPrimary),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    'DontsKb',
                    style: kb.serifTextStyle(
                      fontSize: 17,
                      fontWeight: FontWeight.w700,
                      height: 1.25,
                      color: kb.fg,
                    ),
                  ),
                  const SizedBox(height: 1),
                  Text(
                    '个人知识工作区',
                    style: kb.uiTextStyle(
                      fontSize: 12,
                      height: 1.35,
                      color: kb.fgMuted,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
        const SizedBox(height: 16),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
          decoration: BoxDecoration(
            color: kb.subtle,
            borderRadius: kb.borderRadiusMenuItem,
          ),
          child: Text(
            '连接 ${session.api.origin}',
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: kb.monoTextStyle(
              fontSize: 11.5,
              height: 1.3,
              color: kb.fgMuted,
            ),
          ),
        ),
        const SizedBox(height: 20),
        Text(
          '欢迎回来',
          style: kb.serifTextStyle(
            fontSize: 24,
            fontWeight: FontWeight.w600,
            height: 1.25,
            color: kb.fg,
          ),
        ),
        const SizedBox(height: 6),
        Text(
          '继续阅读、写作，整理你的想法。',
          style: kb.uiTextStyle(fontSize: 13, height: 1.5, color: kb.fgMuted),
        ),
        const SizedBox(height: 22),
        if (skeleton) ...<Widget>[
          _FieldLabel(kb: kb, text: '用户名'),
          const SizedBox(height: 6),
          Container(
            height: 36,
            decoration: BoxDecoration(
              color: kb.subtle,
              borderRadius: kb.borderRadiusControl,
            ),
          ),
          const SizedBox(height: 14),
          _FieldLabel(kb: kb, text: '密码'),
          const SizedBox(height: 6),
          Container(
            height: 36,
            decoration: BoxDecoration(
              color: kb.subtle,
              borderRadius: kb.borderRadiusControl,
            ),
          ),
          const SizedBox(height: 20),
          Container(
            height: 40,
            decoration: BoxDecoration(
              color: kb.subtle,
              borderRadius: kb.borderRadiusControl,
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
                    size: 24,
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
                        horizontal: 10,
                        vertical: 8,
                      ),
                      decoration: BoxDecoration(
                        color: kb.dangerTint,
                        borderRadius: kb.borderRadiusControl,
                        border: Border.all(
                          color: kb.danger.withValues(alpha: 0.28),
                        ),
                      ),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          Padding(
                            padding: const EdgeInsets.only(top: 1),
                            child: Icon(
                              LucideIcons.circleAlert,
                              size: 14,
                              color: kb.danger,
                            ),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              error,
                              style: kb.uiTextStyle(
                                fontSize: 12.5,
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
                const SizedBox(height: 20),
                ShadButton(
                  key: const ValueKey('login-submit'),
                  width: double.infinity,
                  height: 40,
                  enabled: !busy,
                  onPressed: busy ? null : _submit,
                  child: KbBusyLabel(
                    busy: busy,
                    label: '登录',
                    busyLabel: '正在登录',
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
            color: kb.surface,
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
          constraints: const BoxConstraints(maxWidth: 376),
          child: Container(
            padding: EdgeInsets.all(compact ? 22 : 30),
            decoration: BoxDecoration(
              color: kb.surface,
              borderRadius: kb.borderRadiusDialog,
              boxShadow: kb.shadowOverlay,
            ),
            child: restoring
                ? KbSkeleton(
                    key: const ValueKey('login-restoring-skeleton'),
                    enabled: true,
                    child: _buildCardBody(context, kb, skeleton: true),
                  )
                : _buildCardBody(context, kb),
          ),
        );

        return Scaffold(
          backgroundColor: kb.shellTo,
          body: DecoratedBox(
            decoration: BoxDecoration(
              gradient: LinearGradient(
                begin: Alignment.topCenter,
                end: Alignment.bottomCenter,
                colors: <Color>[kb.shellFrom, kb.shellTo],
              ),
            ),
            child: Stack(
              fit: StackFit.expand,
              children: <Widget>[
                SafeArea(
                  child: Center(
                    child: SingleChildScrollView(
                      padding: EdgeInsets.symmetric(
                        horizontal: compact ? 16 : 32,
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
    return Text(
      text,
      style: kb.uiTextStyle(
        fontSize: 12.5,
        fontWeight: FontWeight.w500,
        height: 1.3,
        color: kb.fg,
      ),
    );
  }
}
