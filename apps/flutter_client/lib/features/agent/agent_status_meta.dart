import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';

/// Maps backend Agent task status strings to Native copy and tones.
({String label, KbStatusTone tone, bool showDot, bool breathing})
agentTaskStatusMeta(Object? status) {
  return switch (status) {
    'queued' => (
      label: '排队中',
      tone: KbStatusTone.neutral,
      showDot: true,
      breathing: false,
    ),
    'running' => (
      label: '执行中',
      tone: KbStatusTone.primary,
      showDot: true,
      breathing: true,
    ),
    'stopping' => (
      label: '正在停止',
      tone: KbStatusTone.warning,
      showDot: true,
      breathing: true,
    ),
    'waiting_confirmation' => (
      label: '等待确认',
      tone: KbStatusTone.warning,
      showDot: true,
      breathing: false,
    ),
    'completed' => (
      label: '已完成',
      tone: KbStatusTone.success,
      showDot: false,
      breathing: false,
    ),
    'blocked' => (
      label: '已暂停',
      tone: KbStatusTone.warning,
      showDot: true,
      breathing: false,
    ),
    'cancelled' => (
      label: '已停止',
      tone: KbStatusTone.neutral,
      showDot: false,
      breathing: false,
    ),
    _ => (
      label: '$status',
      tone: KbStatusTone.neutral,
      showDot: false,
      breathing: false,
    ),
  };
}

/// Maps backend Agent proposal status strings to Native copy and tones.
({String label, KbStatusTone tone}) agentProposalStatusMeta(Object? status) {
  return switch (status) {
    'pending' => (label: '待确认', tone: KbStatusTone.warning),
    'applied' => (label: '已应用', tone: KbStatusTone.success),
    'rejected' => (label: '已拒绝', tone: KbStatusTone.neutral),
    'expired' => (label: '已过期', tone: KbStatusTone.neutral),
    'cancelled' => (label: '已取消', tone: KbStatusTone.neutral),
    'conflicted' => (label: '存在冲突', tone: KbStatusTone.danger),
    'executing' => (label: '处理中', tone: KbStatusTone.primary),
    'unknown' => (label: '结果未知', tone: KbStatusTone.warning),
    _ => (label: '${status ?? ''}', tone: KbStatusTone.neutral),
  };
}

/// Maps backend Agent delivery status codes to Native copy and tones.
({String label, KbStatusTone tone}) agentDeliveryStatusMeta(Object? status) {
  return switch (status) {
    'delivered' => (label: '已交付', tone: KbStatusTone.success),
    'draft' => (label: '草稿', tone: KbStatusTone.warning),
    'pending_approval' => (label: '待审批', tone: KbStatusTone.warning),
    'pending' => (label: '待交付', tone: KbStatusTone.neutral),
    'incomplete' => (label: '未完成', tone: KbStatusTone.warning),
    'failed' => (label: '失败', tone: KbStatusTone.danger),
    'unknown' => (label: '结果待核实', tone: KbStatusTone.warning),
    _ => (label: '${status ?? ''}', tone: KbStatusTone.neutral),
  };
}

/// Resolves the authoritative task blocker message: prefers server-provided
/// `task['blockerMessage']` first, falling back to the synced blocker catalog.
String? agentTaskBlockerMessage(Map<String, dynamic> task) {
  final serverMessage = kbNonEmptyString(task['blockerMessage']);
  if (serverMessage != null) return serverMessage;
  final code = agentTaskBlockerCode(task);
  return code == null ? null : agentBlockerLabel(code);
}

/// Maps backend Agent blocker or delivery reason codes to readable Chinese copy.
String agentBlockerLabel(Object? code, {String? serverMessage}) {
  final normalized = kbNonEmptyString(serverMessage);
  if (normalized != null) return normalized;
  return agentKnownBlockerLabel(code) ?? '任务已暂停';
}

String? agentKnownBlockerLabel(Object? code) {
  return switch (code) {
    // 1. 沙箱、工作区与检查点相关阻塞原因
    'agent_sandbox_unavailable' => '执行环境暂不可用，请检查执行服务配置。',
    'sandbox_unavailable' => '执行环境暂不可用，请稍后重试。',
    'sandbox_lost' => '执行环境已失效，已保存成果仍可打开。',
    'sandbox_failed' => '运行环境不可用或已失效，已保存成果仍可打开',
    'sandbox_owner_busy' => '另一个任务正在使用执行环境，请等待或停止该任务。',
    'sandbox_command_unknown' => '上次代码执行结果未获确认，不能自动重发。请先核对已经保存的输出。',
    'sandbox_creation_unknown' => '沙箱创建结果未获确认，正在核实并回收原实例。',
    'sandbox_start_unconfirmed' => '沙箱启动未获确认，正在核实原实例。',
    'sandbox_deadline' => '执行环境已超过运行期限，当前成果已保留。',
    'sandbox_not_running' => '执行环境当前未在运行，请重试或重新发起任务。',
    'sandbox_cleanup_pending' => '执行环境释放尚未确认，请稍后再试。',
    'workspace_checkpoint_expired' => '临时工作区检查点已过期，请重新发起任务。',
    'workspace_checkpoint_unavailable' => '临时工作区文件已不可用，请重新发起任务。',
    'workspace_checkpoint_failed' => '工作区变更未能保存检查点，执行已暂停。',
    'workspace_restore_failed' => '未能恢复工作区，请稍后重试。',

    // 2. 预算、模型与联网服务阻塞原因
    'budget_exhausted_before_dispatch' => '本次处理已达到执行上限，这项操作尚未执行。',
    'agent_budget_exhausted' => '本次处理已达到执行上限，当前结果已保留。',
    'payload_too_large' => '生成内容已达到本次长度上限，当前结果已保留。',
    'tavily_not_configured' => '连接网页读取服务后，可以重新抓取并读取该网页。',
    'agent_model_unavailable' => '模型配置已变化或暂不可用。',
    'agent_vision_required' => '本任务包含图片。请选择支持图片输入的模型，再继续任务。',
    'scope_required' => '材料可能超过当前模型的处理范围，请减少材料或更换模型后继续。',
    'budget_exhausted' ||
    'model_budget_exhausted' ||
    'tool_budget_exhausted' ||
    'active_time_budget_exhausted' => '当前轮次执行预算已用尽，可继续下一轮',

    // 3. 会话、执行生命周期与模型输出阻塞原因
    'session_revoked' => '登录已失效，请重新登录后继续。',
    'execution_interrupted' => '上次处理意外中断。',
    'execution_stopped' => '本次执行已停止。',
    'model_output_incomplete' => '模型输出不完整，处理已暂停',
    'model_stream_interrupted' => '模型连接在回复完成前中断。已完成的工作已保留。',
    'model_output_limit' => '模型已达到单次输出上限。你可以继续任务，也可以直接发送新问题。',
    'model_request_timeout' => '等待模型响应超时，任务已暂停。',
    'model_execution_failed' => '模型未能完成回答。',
    'edit_check_failed' => '尚未完整覆盖修改目标，正式回执已保留。',
    'answer_citations_unverified' => '回答中的引用缺少阅读记录。',
    'research_check_failed' => '研究结果尚未核实。',
    'completion_check_failed' => '回答未通过完整性检查。',
    'no_progress_stopped' => '多次尝试未取得新进展，已自动停止，当前结果已保留。',
    'external_outcome_unknown' => '外部操作结果尚未核实，请先核对原操作后再继续。',
    'partial_delivery' => '已完成部分交付成果，其余项目仍待继续处理。',
    'approval_required' => '需要你确认后继续执行。',
    'proposal_expired' => '提案已过期。',

    // 4. 提案冲突、收集、图表渲染与产物交付缺口编码
    'revision_conflict' => '文章已更新，原提案未应用。',
    'proposal_rejected' => '提案已拒绝。',
    'capture_source_unavailable' => '这次未能取得网页正文。',
    'diagram_preview_unavailable' => '图表预览暂不可用。',
    'diagram_visual_review_failed' => '这张图还需要调整。',
    'output_unpublished' => '文件尚未正式发布。',
    'output_missing' => '尚未生成所需文件。',
    _ => null,
  };
}
