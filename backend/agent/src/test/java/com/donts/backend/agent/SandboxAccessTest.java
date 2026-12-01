package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.sandbox.SandboxAdmissions;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.sandbox.port.SandboxAvailability;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.*;
import org.junit.jupiter.api.Test;

class SandboxAccessTest {
  @Test
  void disabledTaskNeedsNoExternalConfigurationOrAssetReads() {
    var assets = mock(AssetApi.class);
    var availability = mock(SandboxAvailability.class);
    new SandboxAdmissions(SandboxFixtures.provider(AssetApi.class, assets), availability)
        .validate("owner", ExecutionInputs.empty());
    verifyNoInteractions(assets, availability);
  }

  @Test
  void otherOwnerMaterialsAreRejectedIndependentlyOfExecutionAvailability() {
    var assets = mock(AssetApi.class);
    var availability = mock(SandboxAvailability.class);
    var admissions =
        new SandboxAdmissions(SandboxFixtures.provider(AssetApi.class, assets), availability);
    var input = new ExecutionInputs(List.of(UUID.randomUUID().toString()));
    when(assets.requireOwned("owner", input.inputAssetIds()))
        .thenThrow(new BusinessException(ErrorCode.NOT_FOUND));
    assertThatThrownBy(() -> admissions.validate("owner", input))
        .isInstanceOf(BusinessException.class);
  }
}
