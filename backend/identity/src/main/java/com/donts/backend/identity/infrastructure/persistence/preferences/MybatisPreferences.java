package com.donts.backend.identity.infrastructure.persistence.preferences;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.domain.preferences.model.DocumentFont;
import com.donts.backend.identity.domain.preferences.model.DocumentWidth;
import com.donts.backend.identity.domain.preferences.model.Preferences;
import com.donts.backend.identity.domain.preferences.model.PreferencesPatch;
import com.donts.backend.identity.domain.preferences.model.Theme;
import com.donts.backend.identity.domain.preferences.repository.PreferencesRepository;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;

@Repository
@RequiredArgsConstructor
public class MybatisPreferences implements PreferencesRepository {
  /**
   * 偏好读取与原子字段级 JSONB 合并；并发冲突由 PostgreSQL 行更新串行解决。
   */
  private final PreferencesMapper mapper;

  @Override
  public Optional<Preferences> findOwned(String ownerId) {
    String json = mapper.findOwned(ownerId);
    if (json == null || json.isBlank()) {
      return Optional.empty();
    }
    PreferencesRow row = JsonUtils.fromJson(json, PreferencesRow.class);
    if (row.isEmpty()) {
      return Optional.empty();
    }
    return Optional.of(preferences(row));
  }

  @Override
  public Preferences patchOwned(String ownerId, PreferencesPatch patch) {
    PreferencesRow payload =
        new PreferencesRow(
            patch.theme() == null ? null : patch.theme().getCode(),
            patch.documentFont() == null ? null : patch.documentFont().getCode(),
            patch.documentWidth() == null ? null : patch.documentWidth().getCode());
    String patchJson = JsonUtils.toJson(payload);
    String updated = mapper.patchOwned(ownerId, patchJson);
    if (updated == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    PreferencesRow row = JsonUtils.fromJson(updated, PreferencesRow.class);
    return preferences(row);
  }

  private Preferences preferences(PreferencesRow row) {
    Theme theme = row.theme() == null ? Theme.SYSTEM : Theme.fromCode(row.theme());
    DocumentFont font =
        row.documentFont() == null ? DocumentFont.SANS : DocumentFont.fromCode(row.documentFont());
    DocumentWidth width =
        row.documentWidth() == null
            ? DocumentWidth.STANDARD
            : DocumentWidth.fromCode(row.documentWidth());
    return new Preferences(theme, font, width);
  }
}
