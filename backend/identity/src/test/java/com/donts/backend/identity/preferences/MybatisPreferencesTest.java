package com.donts.backend.identity.preferences;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.domain.preferences.model.DocumentFont;
import com.donts.backend.identity.domain.preferences.model.DocumentWidth;
import com.donts.backend.identity.domain.preferences.model.Preferences;
import com.donts.backend.identity.domain.preferences.model.PreferencesPatch;
import com.donts.backend.identity.domain.preferences.model.Theme;
import com.donts.backend.identity.infrastructure.persistence.preferences.MybatisPreferences;
import com.donts.backend.identity.infrastructure.persistence.preferences.PreferencesMapper;
import org.junit.jupiter.api.Test;

class MybatisPreferencesTest {
  private final PreferencesMapper mapper = mock(PreferencesMapper.class);
  private final MybatisPreferences repository = new MybatisPreferences(mapper);

  @Test
  void emptyJsonObjectReturnsEmptyOptionalWithoutMutatingAccount() {
    when(mapper.findOwned("alice")).thenReturn("{}");
    assertThat(repository.findOwned("alice")).isEmpty();

    when(mapper.findOwned("missing")).thenReturn(null);
    assertThat(repository.findOwned("missing")).isEmpty();
  }

  @Test
  void decodesPartialAndExtensibleJsonbPayloadWithDefaults() {
    when(mapper.findOwned("alice")).thenReturn("{\"theme\":\"dark\",\"futureSetting\":true}");
    assertThat(repository.findOwned("alice"))
        .contains(new Preferences(Theme.DARK, DocumentFont.SANS, DocumentWidth.STANDARD));
  }

  @Test
  void patchesOnlyProvidedFieldsAndFailsWhenAccountIsMissing() {
    PreferencesPatch patch = new PreferencesPatch(null, DocumentFont.SERIF, null);
    when(mapper.patchOwned("alice", "{\"documentFont\":\"serif\"}"))
        .thenReturn("{\"theme\":\"dark\",\"documentFont\":\"serif\",\"documentWidth\":\"wide\"}");

    Preferences merged = repository.patchOwned("alice", patch);
    assertThat(merged)
        .isEqualTo(new Preferences(Theme.DARK, DocumentFont.SERIF, DocumentWidth.WIDE));
    verify(mapper).patchOwned("alice", "{\"documentFont\":\"serif\"}");

    when(mapper.patchOwned("missing", "{\"documentFont\":\"serif\"}")).thenReturn(null);
    assertThatThrownBy(() -> repository.patchOwned("missing", patch))
        .isInstanceOfSatisfying(
            BusinessException.class,
            error -> assertThat(error.getCode()).isEqualTo(ErrorCode.NOT_FOUND));
  }
}
