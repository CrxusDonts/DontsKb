package com.donts.backend.maintenance;

import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 维护工具统一使用的固定失败编码及脱敏输出白名单策略。
 */
@Getter
@RequiredArgsConstructor
public enum MaintenanceFailureCode {
  /**
   * 离线归档目录结构、清单形状或文件摘要校验失败。
   */
  ARCHIVE_INTEGRITY("archive_integrity", "离线归档完整性校验失败", true),

  /**
   * 下载对象时声明长度与实际读取字节不一致。
   */
  OBJECT_INTEGRITY("object_integrity", "对象字节长度校验失败", true),

  /**
   * 对象存储清单与数据库记录的预期对象不一致。
   */
  METADATA_INTEGRITY("metadata_integrity", "对象元数据与数据库清单不一致", true),

  /**
   * 对象存储分页结果声明截断但未提供续传游标。
   */
  OBJECT_LISTING_INCOMPLETE("object_listing_incomplete", "对象列举分页游标缺失", true),

  /**
   * 对象列举中出现重复对象键。
   */
  OBJECT_LISTING_DUPLICATE("object_listing_duplicate", "对象列举存在重复对象键", true),

  /**
   * 恢复目标对象桶非空，拒绝覆盖写入。
   */
  TARGET_BUCKET_NOT_EMPTY("target_bucket_not_empty", "恢复目标桶非空", true),

  /**
   * 上传到目标桶后的对象回读校验失败。
   */
  RESTORED_OBJECT_INTEGRITY("restored_object_integrity", "恢复后对象回读校验失败", true),

  /**
   * 维护数据库连接串或参数格式不满足只读显式约定。
   */
  INVALID_DATABASE_CONFIGURATION("invalid_database_configuration", "数据库维护配置无效", true),

  /**
   * 缺少必需的维护配置环境变量或对象端点合法性不足。
   */
  MISSING_EXPLICIT_CONFIGURATION("missing_explicit_configuration", "缺少显式维护配置参数", true),

  /**
   * 数据库中存在除当前维护会话外的其他客户端连接。
   */
  DATABASE_HAS_OTHER_CLIENTS("database_has_other_clients", "数据库仍存在其他客户端连接", true),

  /**
   * 恢复目标数据库已包含用户对象，拒绝导入。
   */
  TARGET_DATABASE_NOT_EMPTY("target_database_not_empty", "恢复目标数据库非空", true),

  /**
   * 源数据库尚未初始化新后端核心表结构。
   */
  SOURCE_NOT_INITIALIZED_BACKEND("source_not_initialized_backend", "源库未初始化为新后端架构", true),

  /**
   * 未显式声明停写窗口确认标志。
   */
  WRITERS_MUST_BE_STOPPED("writers_must_be_stopped", "必须在停写窗口内执行维护命令", true),

  /**
   * 参数个数不合法或动作不属于公开维护命令。
   */
  INVALID_MAINTENANCE_COMMAND("invalid_maintenance_command", "无效的维护命令或参数", true),

  /**
   * 未列入白名单的底层异常收敛为该脱敏失败码。
   */
  MAINTENANCE_FAILED("maintenance_failed", "已脱敏的通用维护失败", false),

  /**
   * 当前 JVM 缺少 SHA-256 摘要实现，输出前统一收敛为通用失败码。
   */
  SHA256_UNAVAILABLE("sha256_unavailable", "运行环境不支持SHA-256算法", false);

  /**
   * 日志与运维脚本匹配使用的稳定小写失败码。
   */
  private final String code;

  /**
   * 失败码的中文业务说明。
   */
  private final String desc;

  /**
   * 是否允许直接向日志与调用脚本透传该失败码，防止泄露底层端点或凭据信息。
   */
  private final boolean safeReportable;

  /**
   * 构造携带当前稳定失败码的非受检异常，不附加底层敏感细节。
   *
   * @return 仅包含固定失败码的异常实例
   */
  public IllegalStateException exception() {
    return new IllegalStateException(code);
  }

  /**
   * 按稳定编码查找匹配的维护失败码枚举。
   *
   * @param code 异常携带的原始编码
   * @return 匹配的失败码枚举，未匹配时返回空
   */
  public static Optional<MaintenanceFailureCode> findByCode(String code) {
    if (code == null) {
      return Optional.empty();
    }
    for (MaintenanceFailureCode failure : values()) {
      if (failure.code.equals(code)) {
        return Optional.of(failure);
      }
    }
    return Optional.empty();
  }

  /**
   * 只输出安全白名单中的失败编码，其余异常统一收敛为 {@link #MAINTENANCE_FAILED}。
   *
   * @param rawCode 异常消息中的原始编码
   * @return 允许公开输出的脱敏失败编码
   */
  public static String sanitize(String rawCode) {
    return findByCode(rawCode)
        .filter(MaintenanceFailureCode::isSafeReportable)
        .map(MaintenanceFailureCode::getCode)
        .orElse(MAINTENANCE_FAILED.code);
  }
}
