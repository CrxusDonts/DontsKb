package com.donts.backend.identity.preferences;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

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
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.http.converter.json.JacksonJsonHttpMessageConverter;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class PreferencesHttpTest {
  /**
   * 只替换偏好持久化边界，实际绑定与领域输入校验执行真实实现。
   */
  private final PreferencesRepository repository = mock(PreferencesRepository.class);

  /**
   * 当前会话可信账号。
   */
  private final CurrentActor actor = mock(CurrentActor.class);

  /**
   * 采用统一严格 JSON 的真实偏好 HTTP 入口。
   */
  private final MockMvc mvc =
      MockMvcBuilders.standaloneSetup(
              new PreferencesController(new PreferencesService(repository), actor))
          .setMessageConverters(new JacksonJsonHttpMessageConverter(JsonUtils.sharedMapper()))
          .build();

  @Test
  void firstGetReturnsAllDefaultCodesInsideEnvelope() throws Exception {
    when(actor.requireUserId()).thenReturn("alice");
    when(repository.findOwned("alice")).thenReturn(Optional.empty());

    mvc.perform(get("/api/v1/settings/preferences"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.code").value("success"))
        .andExpect(jsonPath("$.data.theme").value("system"))
        .andExpect(jsonPath("$.data.documentFont").value("sans"))
        .andExpect(jsonPath("$.data.documentWidth").value("standard"));
  }

  @Test
  void patchAllowsOneFieldAndReturnsFullMergedPreferences() throws Exception {
    when(actor.requireUserId()).thenReturn("alice");
    PreferencesPatch update = new PreferencesPatch(null, DocumentFont.SERIF, null);
    when(repository.patchOwned("alice", update))
        .thenReturn(new Preferences(Theme.DARK, DocumentFont.SERIF, DocumentWidth.WIDE));

    mvc.perform(
            patch("/api/v1/settings/preferences")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"documentFont\":\"serif\"}"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.data.theme").value("dark"))
        .andExpect(jsonPath("$.data.documentFont").value("serif"))
        .andExpect(jsonPath("$.data.documentWidth").value("wide"));
    verify(repository).patchOwned("alice", update);
  }

  @Test
  void patchRejectsExplicitNullUnknownFieldsAndImplicitScalarConversions() throws Exception {
    for (String input :
        List.of(
            "{\"theme\":null}",
            "{\"documentFont\":null}",
            "{\"documentWidth\":null}",
            "{\"theme\":false}",
            "{\"documentFont\":1}",
            "{\"readingWidth\":\"wide\"}",
            "{\"theme\":\"dark\",\"ownerId\":\"bob\"}")) {
      mvc.perform(
              patch("/api/v1/settings/preferences")
                  .contentType(MediaType.APPLICATION_JSON)
                  .content(input))
          .andExpect(status().isBadRequest());
    }
  }
}
