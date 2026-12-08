import 'dart:async';
import 'dart:io' show SocketException;

import 'package:dio/dio.dart';

import '../../data/api_client.dart';

const agentRestoredUnconfirmedReason = '重开应用前未收到确认，可重试核实';

typedef AgentSubmissionFailure = ({
  bool rejected,
  String reason,
  String? code,
  String? actionHint,
  bool shouldReloadModels,
});

bool isAgentReplaceStateConflict(
  Object error, {
  required Map<String, dynamic> body,
  required bool approvalModeMismatch,
}) {
  if (approvalModeMismatch || body['replaceTaskId'] is! String) return false;
  if (error is! ApiException) return false;
  final status = error.statusCode;
  final code = error.code;
  return status == 404 ||
      (status == 409 && (code == 'operation_conflict' || code == null));
}

bool isAgentSubmissionRejected(
  Object error, {
  required bool approvalModeMismatch,
}) {
  if (approvalModeMismatch) return true;
  if (error is ApiException) {
    if (error.code == 'agent_model_unavailable' ||
        error.code == 'agent_sandbox_unavailable') {
      return true;
    }
    final status = error.statusCode;
    return status != null &&
        status >= 400 &&
        status < 500 &&
        status != 408 &&
        status != 429;
  }
  return false;
}

String? _cleanApiMessage(String raw) {
  final trimmed = raw.trim();
  if (trimmed.isEmpty || trimmed.length > 120) return null;
  if (trimmed.contains('\n') || trimmed.contains('\r')) return null;
  final lower = trimmed.toLowerCase();
  if (lower.startsWith('apiexception') ||
      lower.startsWith('dioexception') ||
      lower.startsWith('exception:') ||
      lower.startsWith('error:') ||
      lower.startsWith('formatexception') ||
      lower.startsWith('socketexception') ||
      lower.startsWith('timeoutexception') ||
      lower.contains('<!doctype') ||
      lower.contains('<html')) {
    return null;
  }
  return trimmed;
}

AgentSubmissionFailure _failure(
  String reason, {
  required bool rejected,
  String? code,
  String? actionHint,
  bool shouldReloadModels = false,
}) => (
  rejected: rejected,
  reason: reason,
  code: code,
  actionHint: actionHint,
  shouldReloadModels: shouldReloadModels,
);

AgentSubmissionFailure classifyAgentSubmissionFailure(
  Object error, {
  required bool approvalModeMismatch,
  bool isReplaceTask = false,
}) {
  if (approvalModeMismatch) {
    return _failure(
      '会话审批模式已变化，请确认后再发',
      rejected: true,
      code: error is ApiException ? error.code : null,
    );
  }
  if (error is ApiException) {
    return _classifyApiException(error, isReplaceTask: isReplaceTask);
  }
  if (error is TimeoutException) {
    return _failure('请求超时，未能确认是否送达', rejected: false);
  }
  if (error is DioException) {
    return _classifyDioException(error);
  }
  if (error is SocketException) {
    return _failure('网络连接中断，未能确认是否送达', rejected: false);
  }
  return _failure('未能确认是否送达，可重试核实', rejected: false);
}

AgentSubmissionFailure _classifyApiException(
  ApiException error, {
  bool isReplaceTask = false,
}) {
  final code = error.code;
  final status = error.statusCode;
  if (isReplaceTask &&
      (status == 404 ||
          (status == 409 &&
              (code == 'operation_conflict' || code == null)))) {
    return _failure(
      '上一条消息状态已变化，请确认后重发',
      rejected: true,
      code: code,
    );
  }
  if (code == 'agent_model_unavailable') {
    return _failure(
      '模型服务暂不可用，请先检查模型配置',
      rejected: true,
      code: code,
      actionHint: 'model_settings',
      shouldReloadModels: true,
    );
  }
  if (code == 'agent_sandbox_unavailable') {
    return _failure('代码沙箱暂不可用，请检查 E2B 配置', rejected: true, code: code);
  }
  if (code == 'agent_vision_required') {
    return _failure(
      '当前消息包含图片，请切换到支持视觉的模型',
      rejected: true,
      code: code,
      actionHint: 'model_settings',
    );
  }
  if (status == 401) {
    return _failure(
      '登录已过期，请重新登录后再试',
      rejected: true,
      code: code,
      actionHint: 'relogin',
    );
  }
  if (status == 403) {
    return _failure('没有权限执行此操作', rejected: true, code: code);
  }
  if (status == 404) {
    return _failure('会话或引用对象不存在，请刷新后重试', rejected: true, code: code);
  }
  if (status == 413) {
    return _failure('内容或附件超出大小限制，请精简后再发', rejected: true, code: code);
  }
  if (status == 409) {
    return switch (code) {
      'document_revision_conflict' => _failure(
        '目标文章已更新，请重新选择后再发',
        rejected: true,
        code: code,
      ),
      'revision_conflict' => _failure(
        '模型或会话配置已变化，请确认后再发',
        rejected: true,
        code: code,
        shouldReloadModels: true,
      ),
      'operation_conflict' => _failure(
        '操作状态已变化，请核对后再发',
        rejected: true,
        code: code,
      ),
      'agent_document_draft_scope' => _failure(
        '请按选定的文章草稿范围重新发送',
        rejected: true,
        code: code,
      ),
      'agent_budget_exhausted' => _failure(
        '本次执行预算已用尽',
        rejected: true,
        code: code,
      ),
      _ => _failure(
        _cleanApiMessage(error.message) ?? '当前状态已变化，请核对后再发',
        rejected: true,
        code: code,
      ),
    };
  }
  if (status == 400 ||
      (status != null &&
          status >= 400 &&
          status < 500 &&
          status != 408 &&
          status != 429)) {
    return _failure(
      _cleanApiMessage(error.message) ?? '请求内容不合法，请检查后重发',
      rejected: true,
      code: code,
    );
  }
  if (status == 429) {
    return _failure('请求过于频繁，请稍后重试', rejected: false, code: code);
  }
  if (status == 408) {
    return _failure('请求超时，未能确认是否送达', rejected: false, code: code);
  }
  if (status == 503) {
    return _failure('服务暂时不可用，请稍后重试', rejected: false, code: code);
  }
  if (status != null && status >= 500) {
    return _failure('服务暂时异常，未能确认是否送达', rejected: false, code: code);
  }
  final lower = error.message.toLowerCase();
  if (code == upstreamTimeoutCode ||
      lower.contains('超时') ||
      lower.contains('timeout')) {
    return _failure('请求超时，未能确认是否送达', rejected: false, code: code);
  }
  if (lower.contains('无法连接') ||
      lower.contains('网络') ||
      lower.contains('offline') ||
      lower.contains('socket') ||
      lower.contains('connection')) {
    return _failure('网络连接中断，未能确认是否送达', rejected: false, code: code);
  }
  return _failure('未能确认是否送达，可重试核实', rejected: false, code: code);
}

AgentSubmissionFailure _classifyDioException(DioException error) {
  if (error.type == DioExceptionType.connectionTimeout ||
      error.type == DioExceptionType.sendTimeout ||
      error.type == DioExceptionType.receiveTimeout) {
    return _failure('请求超时，未能确认是否送达', rejected: false);
  }
  if (error.type == DioExceptionType.connectionError ||
      error.error is SocketException) {
    return _failure('网络连接中断，未能确认是否送达', rejected: false);
  }
  if (error.response?.statusCode case final status?) {
    return _classifyApiException(ApiException(message: '', statusCode: status));
  }
  return _failure('网络连接中断，未能确认是否送达', rejected: false);
}
