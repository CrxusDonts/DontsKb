package com.donts.backend.identity.api;

/**
 * 账号通用外观与阅读偏好公共边界；仅暴露主题、正文字体与正文宽度读写，严禁暴露登录登出、密码凭据或设备会话管理能力。
 */
public interface AccountPreferencesApi {
  /**
   * 读取指定账号当前的通用外观与阅读偏好；未配置时返回系统默认值，不触发写入。
   *
   * @param ownerId 可信账号标识
   * @return 账号通用偏好快照
   */
  PreferencesView getPreferences(String ownerId);

  /**
   * 校验待更新的外观与阅读偏好输入；至少需提供一个非空字段，且每项须为稳定编码。
   *
   * @param update 待校验的偏好更新内容
   * @return 校验后的偏好更新内容
   */
  PreferencesUpdate validateUpdate(PreferencesUpdate update);

  /**
   * 部分更新指定账号的外观与阅读偏好；为 null 的字段保持原值，至少需提供一个字段。
   *
   * @param ownerId 可信账号标识
   * @param update 待更新的外观与阅读偏好字段
   * @return 合并后的最新偏好快照
   */
  PreferencesView updatePreferences(String ownerId, PreferencesUpdate update);

  /**
   * 账号通用外观与阅读偏好只读视图（稳定小写编码）。
   *
   * @param theme 主题策略（system | light | dark）
   * @param documentFont 正文字体（sans | serif）
   * @param documentWidth 正文宽度（standard | wide）
   */
  record PreferencesView(String theme, String documentFont, String documentWidth) {}

  /**
   * 账号外观与阅读偏好部分更新输入；null 表示保留现值，不可全部为 null。
   *
   * @param theme 可选主题策略（system | light | dark）
   * @param documentFont 可选正文字体（sans | serif）
   * @param documentWidth 可选正文宽度（standard | wide）
   */
  record PreferencesUpdate(String theme, String documentFont, String documentWidth) {}
}
