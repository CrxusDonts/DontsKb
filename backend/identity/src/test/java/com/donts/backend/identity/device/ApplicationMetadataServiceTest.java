package com.donts.backend.identity.device;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.identity.application.device.ApplicationMetadataService;
import com.donts.backend.identity.application.device.dto.DeviceIdentityProperties;
import org.junit.jupiter.api.Test;

class ApplicationMetadataServiceTest {
  @Test
  void returnsConfiguredTrustedAppOrigin() {
    ApplicationMetadataService service =
        new ApplicationMetadataService(new DeviceIdentityProperties("https://kb.example.com/"));
    assertThat(service.appOrigin()).isEqualTo("https://kb.example.com");
  }
}
