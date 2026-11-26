package com.donts.backend.common.error;

import lombok.Getter;
import lombok.RequiredArgsConstructor;

@Getter
@RequiredArgsConstructor
public enum ErrorCode {
  /** 会话首轮模型响应不可用，可重试或使用显式任务操作。 */
  AGENT_TURN_UNAVAILABLE("agent_turn_unavailable", "本轮会话模型未能给出有效答复，请重试", 503),
  /**
   * 显式代码任务缺少执行服务配置，不误导为模型故障。
   */
  AGENT_SANDBOX_UNAVAILABLE("agent_sandbox_unavailable", "代码沙箱暂不可用，请检查执行服务配置", 503),
  /**
   * 个人与部署默认模型服务均未完成可用配置。
   */
  AGENT_DOCUMENT_DRAFT_SCOPE("agent_document_draft_scope", "请按选定的文章草稿类型、目标和修订准备候选", 409),
  AGENT_VISION_REQUIRED("agent_vision_required", "此任务包含图片，请选择支持图片输入的模型", 409),
  AGENT_MODEL_UNAVAILABLE("agent_model_unavailable", "请先配置并验证 Agent 模型", 503),
  /**
   * 当前任务或回合执行预算已用尽。
   */
  AGENT_BUDGET_EXHAUSTED("agent_budget_exhausted", "本次执行预算已用尽", 409),
  /**
   * 后台任务运行租约已被新接管者抢占或过期。
   */
  AGENT_LEASE_LOST("agent_lease_lost", "执行租约已失效", 409),
  /** 模型估计上下文超过已知窗口，需要缩小读取范围。 */
  AGENT_SCOPE_REQUIRED("scope_required", "上下文可能超过模型窗口，请缩小读取范围", 409),
  /** 原始只读结果引用已超过保留期限。 */
  AGENT_RESULT_EXPIRED("agent_result_expired", "执行结果已过期", 410),
  /**
   * 客户端游标对应的增量事件已过保留期，需重新拉取会话快照。
   */
  AGENT_RESYNC_REQUIRED("agent_resync_required", "事件已过期，请重新读取快照", 409),
  /**
   * 设备等待浏览器中的可信账号确认。
   */
  AUTHORIZATION_PENDING("authorization_pending", "等待在浏览器确认授权", 428),
  /**
   * 设备轮询间隔不足。
   */
  SLOW_DOWN("slow_down", "轮询过于频繁，请稍后重试", 429),
  /**
   * 用户明确拒绝设备授权。
   */
  DEVICE_AUTHORIZATION_DENIED("device_authorization_denied", "设备授权已拒绝", 403),
  /**
   * 设备挑战已失效。
   */
  DEVICE_AUTHORIZATION_EXPIRED("device_authorization_expired", "设备授权已过期", 400),
  /**
   * 设备挑战已经完成一次兑换。
   */
  DEVICE_AUTHORIZATION_CONSUMED("device_authorization_consumed", "设备授权已兑换，请重新发起授权", 400),
  /**
   * 授权决定已经作出，不能替换原决定。
   */
  DEVICE_AUTHORIZATION_DECIDED("device_authorization_decided", "设备授权请求已处理", 409),
  /**
   * 当前账号已经存在同名标签。
   */
  TAG_EXISTS("tag_exists", "标签名称已存在", 409),
  /**
   * 当前接口不支持该 HTTP 方法。
   */
  METHOD_NOT_ALLOWED("method_not_allowed", "接口不支持此请求方法", 405),
  /**
   * 请求内容格式不受接口支持。
   */
  UNSUPPORTED_MEDIA_TYPE("unsupported_media_type", "接口只接受规定的内容格式", 415),
  /**
   * 请求参数或正文不合法。
   */
  INVALID_INPUT("invalid_input", "请求参数或正文不合法", 400),
  /**
   * 请先登录。
   */
  UNAUTHENTICATED("unauthenticated", "请先登录", 401),
  /**
   * 用户名或密码错误。
   */
  INVALID_CREDENTIALS("invalid_credentials", "用户名或密码错误", 401),
  /**
   * 资源不存在或不可访问。
   */
  NOT_FOUND("not_found", "资源不存在或不可访问", 404),
  /**
   * 文档已更新，请重新读取后保存。
   */
  DOCUMENT_REVISION_CONFLICT("document_revision_conflict", "目标文章已更新，请重新选择", 409),
  REVISION_CONFLICT("revision_conflict", "文档已更新，请重新读取后保存", 409),
  /**
   * 同一客户端操作标识已经用于其他创建输入。
   */
  OPERATION_CONFLICT("operation_conflict", "操作标识已用于不同请求", 409),
  /**
   * 提交计划与已检查候选不一致，必须重新预览。
   */
  PREVIEW_MISMATCH("preview_mismatch", "编辑计划与预览不一致，请重新预览", 409),
  /**
   * 账号已存在，初始化不会覆盖已有密码。
   */
  ACCOUNT_EXISTS("account_exists", "账号已存在，初始化不会覆盖已有密码", 409),
  /**
   * 请求过于频繁，请稍后重试。
   */
  RATE_LIMITED("rate_limited", "请求过于频繁，请稍后重试", 429),
  /**
   * 请求内容超过大小限制。
   */
  PAYLOAD_TOO_LARGE("payload_too_large", "请求内容超过大小限制", 413),
  /**
   * 依赖服务暂不可用。
   */
  DEPENDENCY_UNAVAILABLE("dependency_unavailable", "依赖服务暂不可用", 503),
  /**
   * 服务暂时无法完成请求。
   */
  INTERNAL_ERROR("internal_error", "服务暂时无法完成请求", 500);

  /**
   * 稳定的对外错误编码。
   */
  private final String code;

  /**
   * 错误的中文业务含义。
   */
  private final String desc;

  /**
   * HTTP 状态码，不引入 Web 框架类型。
   */
  private final int status;
}
