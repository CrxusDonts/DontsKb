package com.donts.backend.identity.infrastructure.persistence.preferences;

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
   * 偏好读取与原子字段级 upsert；并发冲突由 PostgreSQL 行更新串行解决。
   */
  private final PreferencesMapper mapper;

  @Override
  public Optional<Preferences> findOwned(String ownerId) {
    return Optional.ofNullable(mapper.findOwned(ownerId)).map(this::preferences);
  }

  @Override
  public Preferences patchOwned(String ownerId, PreferencesPatch patch) {
    PreferencesRow row =
        mapper.patchOwned(
            ownerId,
            patch.theme() == null ? null : patch.theme().getCode(),
            patch.documentFont() == null ? null : patch.documentFont().getCode(),
            patch.documentWidth() == null ? null : patch.documentWidth().getCode());
    return preferences(row);
  }

  private Preferences preferences(PreferencesRow row) {
    return new Preferences(
        Theme.fromCode(row.theme()),
        DocumentFont.fromCode(row.documentFont()),
        DocumentWidth.fromCode(row.documentWidth()));
  }
}
