package com.donts.backend.identity.preferences;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.AccountPreferencesApi;
import com.donts.backend.identity.api.AccountPreferencesApi.PreferencesUpdate;
import com.donts.backend.identity.api.AccountPreferencesApi.PreferencesView;
import com.donts.backend.identity.application.preferences.AccountPreferencesFacade;
import com.donts.backend.identity.application.preferences.PreferencesService;
import com.donts.backend.identity.domain.preferences.model.DocumentFont;
import com.donts.backend.identity.domain.preferences.model.DocumentWidth;
import com.donts.backend.identity.domain.preferences.model.Preferences;
import com.donts.backend.identity.domain.preferences.model.Theme;
import java.lang.reflect.Method;
import java.util.Arrays;
import org.junit.jupiter.api.Test;

class AccountPreferencesFacadeTest {
  private final PreferencesService preferencesService = mock(PreferencesService.class);
  private final AccountPreferencesFacade facade = new AccountPreferencesFacade(preferencesService);

  @Test
  void getPreferencesReturnsOwnerScopedCodes() {
    when(preferencesService.get("alice"))
        .thenReturn(new Preferences(Theme.DARK, DocumentFont.SERIF, DocumentWidth.WIDE));

    PreferencesView view = facade.getPreferences("alice");

    assertThat(view).isEqualTo(new PreferencesView("dark", "serif", "wide"));
    verify(preferencesService).get("alice");
  }

  @Test
  void getPreferencesRejectsBlankOwner() {
    assertThatThrownBy(() -> facade.getPreferences(" "))
        .isInstanceOf(BusinessException.class)
        .extracting("code")
        .isEqualTo(ErrorCode.INVALID_INPUT);
    assertThatThrownBy(() -> facade.getPreferences(null))
        .isInstanceOf(BusinessException.class)
        .extracting("code")
        .isEqualTo(ErrorCode.INVALID_INPUT);
    verifyNoInteractions(preferencesService);
  }

  @Test
  void updatePreferencesValidatesAndDelegatesPartialPatch() {
    when(preferencesService.patch("alice", "light", null, "wide"))
        .thenReturn(new Preferences(Theme.LIGHT, DocumentFont.SANS, DocumentWidth.WIDE));

    PreferencesView updated =
        facade.updatePreferences("alice", new PreferencesUpdate("light", null, "wide"));

    assertThat(updated).isEqualTo(new PreferencesView("light", "sans", "wide"));
    verify(preferencesService).patch("alice", "light", null, "wide");
  }

  @Test
  void rejectsInvalidOrEmptyPreferenceUpdatesBeforeCallingService() {
    assertThatThrownBy(() -> facade.updatePreferences("alice", null))
        .isInstanceOf(BusinessException.class)
        .extracting("code")
        .isEqualTo(ErrorCode.INVALID_INPUT);
    assertThatThrownBy(
            () -> facade.updatePreferences("alice", new PreferencesUpdate(null, null, null)))
        .isInstanceOf(BusinessException.class)
        .extracting("code")
        .isEqualTo(ErrorCode.INVALID_INPUT);
    assertThatThrownBy(
            () -> facade.updatePreferences("alice", new PreferencesUpdate("Dark", null, null)))
        .isInstanceOf(BusinessException.class)
        .extracting("code")
        .isEqualTo(ErrorCode.INVALID_INPUT);
    assertThatThrownBy(
            () -> facade.updatePreferences("alice", new PreferencesUpdate(null, "mono", null)))
        .isInstanceOf(BusinessException.class)
        .extracting("code")
        .isEqualTo(ErrorCode.INVALID_INPUT);
    assertThatThrownBy(
            () -> facade.updatePreferences("alice", new PreferencesUpdate(null, null, "full")))
        .isInstanceOf(BusinessException.class)
        .extracting("code")
        .isEqualTo(ErrorCode.INVALID_INPUT);
    assertThatThrownBy(
            () -> facade.updatePreferences(" ", new PreferencesUpdate("dark", null, null)))
        .isInstanceOf(BusinessException.class)
        .extracting("code")
        .isEqualTo(ErrorCode.INVALID_INPUT);
    verifyNoInteractions(preferencesService);
  }

  @Test
  void publicContractExposesOnlySafePreferenceMethods() {
    assertThat(
            Arrays.stream(AccountPreferencesApi.class.getDeclaredMethods())
                .map(Method::getName)
                .toList())
        .containsExactlyInAnyOrder("getPreferences", "validateUpdate", "updatePreferences");
  }
}
