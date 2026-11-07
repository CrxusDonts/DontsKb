package com.donts.backend.identity.application.preferences;

import com.donts.backend.identity.domain.preferences.model.DocumentFont;
import com.donts.backend.identity.domain.preferences.model.DocumentWidth;
import com.donts.backend.identity.domain.preferences.model.Preferences;
import com.donts.backend.identity.domain.preferences.model.PreferencesPatch;
import com.donts.backend.identity.domain.preferences.model.Theme;
import com.donts.backend.identity.domain.preferences.repository.PreferencesRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class PreferencesService {
  /**
   * 账号级偏好存储边界，部分更新由数据库原子合并。
   */
  private final PreferencesRepository preferences;

  public Preferences get(String ownerId) {
    // 首次读取不写默认行，避免只读访问改变账号设置。
    return preferences.findOwned(ownerId).orElseGet(Preferences::defaults);
  }

  @Transactional
  public Preferences patch(
      String ownerId, String theme, String documentFont, String documentWidth) {
    // 1. 先转换严格稳定编码并校验至少一个字段，拒绝默认值兜底掩盖输入错误。
    PreferencesPatch patch =
        new PreferencesPatch(
            theme == null ? null : Theme.fromCode(theme),
            documentFont == null ? null : DocumentFont.fromCode(documentFont),
            documentWidth == null ? null : DocumentWidth.fromCode(documentWidth));

    // 2. 不先 GET 再覆盖；并发请求只在数据库中更新自己提供的字段并返回实际合并结果。
    return preferences.patchOwned(ownerId, patch);
  }
}
