package com.donts.backend.identity.application.preferences;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.AccountPreferencesApi;
import com.donts.backend.identity.domain.preferences.model.DocumentFont;
import com.donts.backend.identity.domain.preferences.model.DocumentWidth;
import com.donts.backend.identity.domain.preferences.model.Preferences;
import com.donts.backend.identity.domain.preferences.model.PreferencesPatch;
import com.donts.backend.identity.domain.preferences.model.Theme;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Service;

/**
 * 账号外观与阅读偏好的跨模块公开契约实现；仅复用安全偏好用例，不接触任何认证、密码或设备会话实现。
 */
@Service
@RequiredArgsConstructor
public class AccountPreferencesFacade implements AccountPreferencesApi {
  /** 账号外观与阅读偏好应用服务。 */
  private final PreferencesService preferences;

  @Override
  public PreferencesView getPreferences(String ownerId) {
    String verifiedOwner = requireOwner(ownerId);
    Preferences current = preferences.get(verifiedOwner);
    return toView(current);
  }

  @Override
  public PreferencesUpdate validateUpdate(PreferencesUpdate update) {
    if (update == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    PreferencesPatch patch =
        new PreferencesPatch(
            update.theme() == null ? null : Theme.fromCode(update.theme()),
            update.documentFont() == null ? null : DocumentFont.fromCode(update.documentFont()),
            update.documentWidth() == null ? null : DocumentWidth.fromCode(update.documentWidth()));
    return new PreferencesUpdate(
        patch.theme() == null ? null : patch.theme().getCode(),
        patch.documentFont() == null ? null : patch.documentFont().getCode(),
        patch.documentWidth() == null ? null : patch.documentWidth().getCode());
  }

  @Override
  public PreferencesView updatePreferences(String ownerId, PreferencesUpdate update) {
    String verifiedOwner = requireOwner(ownerId);
    PreferencesUpdate checked = validateUpdate(update);
    Preferences updated =
        preferences.patch(
            verifiedOwner, checked.theme(), checked.documentFont(), checked.documentWidth());
    return toView(updated);
  }

  private static String requireOwner(String ownerId) {
    if (StringUtils.isBlank(ownerId)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return ownerId;
  }

  private static PreferencesView toView(Preferences value) {
    return new PreferencesView(
        value.theme().getCode(), value.documentFont().getCode(), value.documentWidth().getCode());
  }
}
