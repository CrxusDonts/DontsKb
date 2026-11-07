package com.donts.backend.identity.preferences;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.CurrentActor;
import com.donts.backend.identity.application.preferences.PreferencesService;
import com.donts.backend.identity.domain.preferences.model.DocumentFont;
import com.donts.backend.identity.domain.preferences.model.DocumentWidth;
import com.donts.backend.identity.domain.preferences.model.Preferences;
import com.donts.backend.identity.domain.preferences.model.PreferencesPatch;
import com.donts.backend.identity.domain.preferences.model.Theme;
import com.donts.backend.identity.domain.preferences.repository.PreferencesRepository;
import com.donts.backend.identity.interfaces.http.preferences.PreferencesController;
import com.donts.backend.identity.interfaces.http.preferences.dto.PatchPreferencesRequest;
import java.util.Optional;
import org.junit.jupiter.api.Test;

class PreferencesFlowTest {
  /** 账号偏好外部存储边界，合并前的业务校验执行真实实现。 */
  private final PreferencesRepository repository = mock(PreferencesRepository.class);

  /** 不通过读取旧快照拼凑写入的真实用例。 */
  private final PreferencesService service = new PreferencesService(repository);

  @Test
  void firstReadReturnsDefaultsWithoutPersistingAnything() {
    when(repository.findOwned("alice")).thenReturn(Optional.empty());

    Preferences result = service.get("alice");

    assertThat(result)
        .isEqualTo(new Preferences(Theme.SYSTEM, DocumentFont.SANS, DocumentWidth.STANDARD));
    verify(repository, never()).patchOwned("alice", new PreferencesPatch(Theme.SYSTEM, null, null));
  }

  @Test
  void partialUpdatePassesOnlyProvidedFieldsToAtomicRepositoryPatch() {
    PreferencesPatch patch = new PreferencesPatch(null, DocumentFont.SERIF, null);
    Preferences merged = new Preferences(Theme.DARK, DocumentFont.SERIF, DocumentWidth.WIDE);
    when(repository.patchOwned("alice", patch)).thenReturn(merged);

    assertThat(service.patch("alice", null, "serif", null)).isEqualTo(merged);

    verify(repository).patchOwned("alice", patch);
    verify(repository, never()).findOwned("alice");
  }

  @Test
  void rejectsEmptyUnknownAndWrongCaseValuesBeforeStorage() {
    assertThatThrownBy(() -> service.patch("alice", null, null, null))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> service.patch("alice", "Dark", null, null))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> service.patch("alice", null, "mono", null))
        .isInstanceOf(BusinessException.class);
    assertThatThrownBy(() -> service.patch("alice", null, null, "full"))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void readsOnlyTrustedOwnerAndReturnsExplicitStableCodes() {
    CurrentActor actor = mock(CurrentActor.class);
    when(actor.requireUserId()).thenReturn("alice");
    when(repository.findOwned("alice"))
        .thenReturn(
            Optional.of(new Preferences(Theme.LIGHT, DocumentFont.SERIF, DocumentWidth.WIDE)));
    PreferencesController controller = new PreferencesController(service, actor);

    assertThat(JsonUtils.toJson(controller.get()))
        .isEqualTo(
            "{\"code\":\"success\",\"desc\":\"成功\",\"data\":{\"theme\":\"light\",\"documentFont\":\"serif\",\"documentWidth\":\"wide\"}}");
    assertThat(Theme.DARK.getDesc()).isNotBlank();
    assertThat(DocumentFont.SERIF.getDesc()).isNotBlank();
    assertThat(DocumentWidth.WIDE.getDesc()).isNotBlank();
  }

  @Test
  void jsonBindingRejectsExplicitNullUnknownFieldsAndScalarCoercion() {
    for (String json :
        new String[] {
          "{\"theme\":null}", "{\"documentFont\":null}", "{\"documentWidth\":null}",
          "{\"readingFont\":\"serif\"}", "{\"theme\":true}", "{\"documentWidth\":20}"
        }) {
      assertThatThrownBy(() -> JsonUtils.fromJson(json, PatchPreferencesRequest.class))
          .as(json)
          .isInstanceOf(RuntimeException.class);
    }
    PatchPreferencesRequest request =
        JsonUtils.fromJson("{\"theme\":\"dark\"}", PatchPreferencesRequest.class);
    assertThat(request.getDocumentFont()).isNull();
    assertThat(request.getDocumentWidth()).isNull();
  }

  @Test
  void storageFailurePropagatesWithoutClaimingPreferenceSaved() {
    PreferencesPatch patch = new PreferencesPatch(Theme.DARK, null, null);
    when(repository.patchOwned("alice", patch)).thenThrow(new IllegalStateException("unavailable"));

    assertThatThrownBy(() -> service.patch("alice", "dark", null, null))
        .isInstanceOf(IllegalStateException.class);
  }
}
