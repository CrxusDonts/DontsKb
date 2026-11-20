package com.donts.backend.agent.application.sandbox.dto;

import java.util.Arrays;
import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 沙箱、工作区与代码作品链路的稳定失败及终止原因码。
 */
@Getter
@RequiredArgsConstructor
public enum SandboxFailureCode {

  /**
   * 沙箱命令结果未知。
   */
  SANDBOX_COMMAND_UNKNOWN("sandbox_command_unknown", "沙箱命令结果未知", true),

  /**
   * 沙箱创建结果未知。
   */
  SANDBOX_CREATION_UNKNOWN("sandbox_creation_unknown", "沙箱创建结果未知", true),

  /**
   * 远端沙箱清理结果待核实。
   */
  SANDBOX_CLEANUP_PENDING("sandbox_cleanup_pending", "远端沙箱清理结果待核实", true),

  /**
   * 沙箱运行已超过截止时间。
   */
  SANDBOX_DEADLINE("sandbox_deadline", "沙箱运行已超过截止时间", true),

  /**
   * 沙箱当前未处于运行态。
   */
  SANDBOX_NOT_RUNNING("sandbox_not_running", "沙箱当前未处于运行态", true),

  /**
   * 派发前沙箱或任务预算已耗尽。
   */
  BUDGET_EXHAUSTED_BEFORE_DISPATCH("budget_exhausted_before_dispatch", "派发前沙箱或任务预算已耗尽", true),

  /**
   * 工作区检查点保存失败。
   */
  WORKSPACE_CHECKPOINT_FAILED("workspace_checkpoint_failed", "工作区检查点保存失败", true),

  /**
   * 工作区检查点不可用。
   */
  WORKSPACE_CHECKPOINT_UNAVAILABLE("workspace_checkpoint_unavailable", "工作区检查点不可用", true),

  /**
   * 沙箱服务当前不可用。
   */
  SANDBOX_UNAVAILABLE("sandbox_unavailable", "沙箱服务当前不可用", false),

  /**
   * 当前用户已有占用中的沙箱槽位。
   */
  SANDBOX_OWNER_BUSY("sandbox_owner_busy", "当前用户已有占用中的沙箱槽位", false),

  /**
   * 沙箱状态发生并发冲突。
   */
  SANDBOX_STATE_CONFLICT("sandbox_state_conflict", "沙箱状态发生并发冲突", false),

  /**
   * 远端沙箱启动结果未确认。
   */
  SANDBOX_START_UNCONFIRMED("sandbox_start_unconfirmed", "远端沙箱启动结果未确认", false),

  /**
   * 沙箱命令跟踪能力不可用。
   */
  SANDBOX_COMMAND_TRACKING_UNAVAILABLE(
      "sandbox_command_tracking_unavailable", "沙箱命令跟踪能力不可用", false),

  /**
   * 沙箱程序执行失败。
   */
  SANDBOX_PROGRAM_FAILED("sandbox_program_failed", "沙箱程序执行失败", false),

  /**
   * 沙箱控制操作标识无效。
   */
  SANDBOX_OPERATION_INVALID("sandbox_operation_invalid", "沙箱控制操作标识无效", false),

  /**
   * 远端沙箱状态核验服务不可用。
   */
  SANDBOX_VERIFICATION_UNAVAILABLE("sandbox_verification_unavailable", "远端沙箱状态核验服务不可用", false),

  /**
   * 远端沙箱列表超出单次核验上限。
   */
  SANDBOX_VERIFICATION_LIMIT("sandbox_verification_limit", "远端沙箱列表超出单次核验上限", false),

  /**
   * 远端沙箱标识无效。
   */
  SANDBOX_ID_INVALID("sandbox_id_invalid", "远端沙箱标识无效", false),

  /**
   * 沙箱序列化状态无效。
   */
  SANDBOX_STATE_INVALID("sandbox_state_invalid", "沙箱序列化状态无效", false),

  /**
   * 已发起远端创建请求。
   */
  CREATION_DISPATCHED("creation_dispatched", "已发起远端创建请求", false),

  /**
   * 沙箱会话已正常请求关闭。
   */
  SESSION_CLOSED("session_closed", "沙箱会话已结束", false),

  /**
   * 沙箱已由同会话后续任务热续接。
   */
  REUSED_BY_NEXT_TASK("reused_by_next_task", "沙箱已由同会话后续任务复用", false),

  /**
   * 沙箱热保持到期或跨会话驱逐回收。
   */
  IDLE_EXPIRED("idle_expired", "沙箱热保持已到期回收", false),

  /**
   * 任务执行被中断。
   */
  EXECUTION_INTERRUPTED("execution_interrupted", "任务执行被中断", false),

  /**
   * 工作区检查点已过期。
   */
  WORKSPACE_CHECKPOINT_EXPIRED("workspace_checkpoint_expired", "工作区检查点已过期", false),

  /**
   * 工作区检查点内容无效。
   */
  WORKSPACE_CHECKPOINT_INVALID("workspace_checkpoint_invalid", "工作区检查点内容无效", false),

  /**
   * 工作区归档包格式或边界无效。
   */
  WORKSPACE_ARCHIVE_INVALID("workspace_archive_invalid", "工作区归档包格式或边界无效", false),

  /**
   * 工作区目标不是普通文件。
   */
  WORKSPACE_NOT_REGULAR_FILE("workspace_not_regular_file", "工作区目标不是普通文件", false),

  /**
   * 工作区导出命令不可用。
   */
  WORKSPACE_EXPORT_UNAVAILABLE("workspace_export_unavailable", "工作区导出命令不可用", false),

  /**
   * 工作区归档导出失败。
   */
  WORKSPACE_EXPORT_FAILED("workspace_export_failed", "工作区归档导出失败", false),

  /**
   * 工作区文件投影校验失败。
   */
  WORKSPACE_PROJECTION_INVALID("workspace_projection_invalid", "工作区文件投影校验失败", false),

  /**
   * 工作区只读投影能力不可用。
   */
  WORKSPACE_PROJECTION_UNAVAILABLE("workspace_projection_unavailable", "工作区只读投影能力不可用", false),

  /**
   * 工作区文件大小超出限制。
   */
  WORKSPACE_FILE_LIMIT("workspace_file_limit", "工作区文件大小超出限制", false),

  /**
   * 工作区文件传输结果未确认。
   */
  WORKSPACE_TRANSFER_UNCONFIRMED("workspace_transfer_unconfirmed", "工作区文件传输结果未确认", false),

  /**
   * 工作区路径非法或越界。
   */
  WORKSPACE_PATH_INVALID("workspace_path_invalid", "工作区路径非法或越界", false),

  /**
   * 禁止访问或覆盖工作区敏感凭证路径。
   */
  WORKSPACE_SECRET_PATH("workspace_secret_path", "禁止访问或覆盖工作区敏感凭证路径", false),

  /**
   * 从检查点恢复工作区失败。
   */
  WORKSPACE_RESTORE_FAILED("workspace_restore_failed", "从检查点恢复工作区失败", false),

  /**
   * 工作区模板与声明不一致。
   */
  CODE_TEMPLATE_MISMATCH("code_template_mismatch", "工作区模板与声明不一致", false),

  /**
   * 代码作品文件在工作区中缺失。
   */
  CODE_FILE_MISSING("code_file_missing", "代码作品声明文件在工作区中缺失", false),

  /**
   * 代码作品文件摘要校验不一致。
   */
  CODE_FILE_DIGEST_MISMATCH("code_file_digest_mismatch", "代码作品文件摘要校验不一致", false),

  /**
   * 代码作品尚未完成声明文件上传。
   */
  CODE_ARTIFACT_INCOMPLETE("code_artifact_incomplete", "代码作品尚未完成声明文件上传", false),

  /**
   * 代码作品版本并发冲突。
   */
  CODE_VERSION_CONFLICT("code_version_conflict", "代码作品版本并发冲突", false),

  /**
   * 文件路径未在代码作品清单中声明。
   */
  CODE_FILE_NOT_DECLARED("code_file_not_declared", "文件路径未在代码作品清单中声明", false),

  /**
   * 需先准备代码作品草稿。
   */
  PREPARE_CODE_ARTIFACT_FIRST("prepare_code_artifact_first", "需先准备代码作品草稿", false),

  /**
   * 沙箱工具运行时上下文缺失或归属不一致。
   */
  SANDBOX_CONTEXT_MISSING("sandbox_context_missing", "沙箱运行时上下文缺失或不一致", false),

  /**
   * 已交付的作品文件不可强制覆盖。
   */
  IMMUTABLE_FILE_NO_FORCE("immutable_file_no_force", "已交付的作品文件不可强制覆盖", false),

  /**
   * 交付文件名与工作区冻结清单声明不一致。
   */
  CODE_FILE_NAME_FROZEN("code_file_name_frozen", "交付文件名与冻结清单不一致", false),

  /**
   * 禁止修改只读输入或技能目录。
   */
  WORKSPACE_READ_ONLY_INPUT("workspace_read_only_input", "禁止修改只读输入或技能目录", false),

  /**
   * 代码技能已撤销或版本已变更。
   */
  CODE_SKILL_REVOKED("code_skill_revoked", "代码技能已撤销或版本已变更", false);

  /**
   * 用于任务 blocker 与修正提示的稳定原因码。
   */
  private final String code;

  /**
   * 中文原因说明。
   */
  private final String desc;

  /**
   * 是否属于阻断当前沙箱继续执行的致命原因。
   */
  private final boolean fatal;

  /**
   * 按稳定原因码查找失败枚举。
   *
   * @param code 稳定原因码
   * @return 匹配的失败原因枚举
   */
  public static Optional<SandboxFailureCode> findByCode(String code) {
    return Arrays.stream(values()).filter(failure -> failure.code.equals(code)).findFirst();
  }
}
