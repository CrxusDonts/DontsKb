package com.donts.backend.agent.domain.task.model;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 任务阻塞原因编码到用户可读中文说明的单一服务端权威目录。
 *
 * <p>统一覆盖全部 {@link TaskBlockerCode}、沙箱失败码、预算/能力错误码与交付缺口编码，避免各客户端重复维护文案。
 */
public final class TaskBlockerCatalog {
  /** 全部已知阻塞原因编码与中文说明的不可变映射表。 */
  private static final Map<String, String> MESSAGES = buildMessages();

  private TaskBlockerCatalog() {}

  /**
   * 按稳定阻塞原因编码解析服务端权威中文提示；输入为空或未知编码时返回 null（调用方或客户端按需兜底）。
   *
   * @param blockerCode 阻塞原因编码，可为空
   * @return 权威中文说明，未匹配时为 null
   */
  public static String messageFor(String blockerCode) {
    if (blockerCode == null || blockerCode.isBlank()) {
      return null;
    }
    String normalized = blockerCode.strip();
    String direct = MESSAGES.get(normalized);
    if (direct != null) {
      return direct;
    }
    return TaskBlockerCode.findByCode(normalized).map(TaskBlockerCode::getDesc).orElse(null);
  }

  /**
   * 返回全部已登记阻塞原因编码与中文提示的只读映射表。
   *
   * @return 不可变映射表
   */
  public static Map<String, String> all() {
    return MESSAGES;
  }

  private static Map<String, String> buildMessages() {
    Map<String, String> map = new LinkedHashMap<>();
    // 1. 沙箱、工作区与检查点相关阻塞原因。
    map.put("agent_sandbox_unavailable", "执行环境暂不可用，请检查执行服务配置。");
    map.put("sandbox_unavailable", "执行环境暂不可用，请稍后重试。");
    map.put("sandbox_lost", "执行环境已失效，已保存成果仍可打开。");
    map.put("sandbox_owner_busy", "另一个任务正在使用执行环境，请等待或停止该任务。");
    map.put("sandbox_command_unknown", "上次代码执行结果未获确认，不能自动重发。请先核对已经保存的输出。");
    map.put("sandbox_creation_unknown", "沙箱创建结果未获确认，正在核实并回收原实例。");
    map.put("sandbox_start_unconfirmed", "沙箱启动未获确认，正在核实原实例。");
    map.put("sandbox_deadline", "执行环境已超过运行期限，当前成果已保留。");
    map.put("sandbox_not_running", "执行环境当前未在运行，请重试或重新发起任务。");
    map.put("sandbox_cleanup_pending", "执行环境释放尚未确认，请稍后再试。");
    map.put("workspace_checkpoint_expired", "临时工作区检查点已过期，请重新发起任务。");
    map.put("workspace_checkpoint_unavailable", "临时工作区文件已不可用，请重新发起任务。");
    map.put("workspace_checkpoint_failed", "工作区变更未能保存检查点，执行已暂停。");
    map.put("workspace_restore_failed", "未能恢复工作区，请稍后重试。");

    // 2. 预算、模型与联网服务阻塞原因。
    map.put("budget_exhausted_before_dispatch", "本次处理已达到执行上限，这项操作尚未执行。");
    map.put("agent_budget_exhausted", "本次处理已达到执行上限，当前结果已保留。");
    map.put("payload_too_large", "生成内容已达到本次长度上限，当前结果已保留。");
    map.put("tavily_research_pending", "Tavily 研究仍在运行，可稍后继续原任务获取报告。");
    map.put("tavily_research_unknown", "Tavily 研究提交结果未知，不能自动重发；请先核实远端状态。");
    map.put("tavily_research_failed", "Tavily 研究失败，已有材料已保留。");
    map.put("tavily_not_configured", "连接网页读取服务后，可以重新抓取并读取该网页。");
    map.put("agent_model_unavailable", "模型配置已变化或暂不可用。");
    map.put("agent_vision_required", "本任务包含图片。请选择支持图片输入的模型，再继续任务。");
    map.put("scope_required", "材料可能超过当前模型的处理范围，请减少材料或更换模型后继续。");

    // 3. 会话、执行生命周期与模型输出阻塞原因（覆盖全部 TaskBlockerCode）。
    map.put(TaskBlockerCode.SESSION_REVOKED.getCode(), "登录已失效，请重新登录后继续。");
    map.put(TaskBlockerCode.EXECUTION_INTERRUPTED.getCode(), "上次处理意外中断。");
    map.put(TaskBlockerCode.EXECUTION_STOPPED.getCode(), "本次执行已停止。");
    map.put(TaskBlockerCode.MODEL_OUTPUT_INCOMPLETE.getCode(), "模型未能完整返回，本次处理已暂停。");
    map.put(TaskBlockerCode.MODEL_STREAM_INTERRUPTED.getCode(), "模型连接在回复完成前中断。已完成的工作已保留。");
    map.put(TaskBlockerCode.MODEL_OUTPUT_LIMIT.getCode(), "模型已达到单次输出上限。你可以继续任务，也可以直接发送新问题。");
    map.put(TaskBlockerCode.MODEL_REQUEST_TIMEOUT.getCode(), "等待模型响应超时，任务已暂停。");
    map.put(TaskBlockerCode.DOCUMENT_CANDIDATE_PENDING.getCode(), "文章或作品尚未完成，当前结果已保留。");
    map.put(TaskBlockerCode.MODEL_EXECUTION_FAILED.getCode(), "模型未能完成回答。");
    map.put(TaskBlockerCode.EDIT_CHECK_FAILED.getCode(), "尚未完整覆盖修改目标，正式回执已保留。");
    map.put(TaskBlockerCode.ANSWER_CITATIONS_UNVERIFIED.getCode(), "回答中的引用缺少阅读记录。");
    map.put(TaskBlockerCode.RESEARCH_CHECK_FAILED.getCode(), "研究结果尚未核实。");
    map.put(TaskBlockerCode.COMPLETION_CHECK_FAILED.getCode(), "回答未通过完整性检查。");
    map.put(TaskBlockerCode.NO_PROGRESS_STOPPED.getCode(), "多次尝试未取得新进展，已自动停止，当前结果已保留。");
    map.put(TaskBlockerCode.EXTERNAL_OUTCOME_UNKNOWN.getCode(), "外部操作结果尚未核实，请先核对原操作后再继续。");
    map.put(TaskBlockerCode.PARTIAL_DELIVERY.getCode(), "已完成部分交付成果，其余项目仍待继续处理。");
    map.put(TaskBlockerCode.APPROVAL_REQUIRED.getCode(), "需要你确认后继续执行。");
    map.put(TaskBlockerCode.PROPOSAL_EXPIRED.getCode(), "提案已过期。");

    // 4. 提案冲突、收集、图表渲染与产物交付缺口编码。
    map.put("revision_conflict", "文章已更新，原提案未应用。");
    map.put("proposal_rejected", "提案已拒绝。");
    map.put("capture_source_unavailable", "这次未能取得网页正文。");
    map.put("diagram_preview_unavailable", "图表预览暂不可用。");
    map.put("diagram_visual_review_failed", "这张图还需要调整。");
    map.put("output_unpublished", "文件尚未正式发布。");
    map.put("output_missing", "尚未生成所需文件。");
    return Collections.unmodifiableMap(map);
  }
}
