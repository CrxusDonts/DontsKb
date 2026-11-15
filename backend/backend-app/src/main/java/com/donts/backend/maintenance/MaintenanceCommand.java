package com.donts.backend.maintenance;

import java.util.Optional;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 离线与停写维护入口公开支持的子命令。
 */
@Getter
@RequiredArgsConstructor
public enum MaintenanceCommand {
  /**
   * 仅在本地离线校验归档清单、数据库转储头与所有文件摘要。
   */
  VERIFY("verify", "离线校验归档"),

  /**
   * 检查源数据库只读连接状态及期望备份对象元数据清单。
   */
  CHECK_SOURCE("check-source", "校验源库状态与元数据清单"),

  /**
   * 检查空恢复目标数据库与目标对象桶，不写入任何数据。
   */
  CHECK_TARGET("check-target", "校验空恢复目标"),

  /**
   * 从对象存储下载全部对象并生成受校验的离线归档清单。
   */
  BACKUP_OBJECTS("backup-objects", "备份对象存储文件"),

  /**
   * 先离线校验归档，再条件上传对象到空目标桶并核对回读摘要。
   */
  RESTORE_OBJECTS("restore-objects", "恢复对象存储文件");

  /**
   * 命令行首参数使用的稳定短横线命令名。
   */
  private final String code;

  /**
   * 子命令的中文业务说明。
   */
  private final String desc;

  /**
   * 按命令行编码解析维护子命令，未匹配时抛出无效命令失败码异常。
   *
   * @param code 命令行传入的动作参数
   * @return 解析后的维护子命令枚举
   */
  public static MaintenanceCommand fromCode(String code) {
    return findByCode(code)
        .orElseThrow(MaintenanceFailureCode.INVALID_MAINTENANCE_COMMAND::exception);
  }

  /**
   * 按命令行编码查找匹配的维护子命令枚举。
   *
   * @param code 命令行传入的动作参数
   * @return 匹配的维护子命令枚举，未匹配时返回空
   */
  public static Optional<MaintenanceCommand> findByCode(String code) {
    for (MaintenanceCommand command : values()) {
      if (command.code.equals(code)) {
        return Optional.of(command);
      }
    }
    return Optional.empty();
  }
}
