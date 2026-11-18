package com.donts.backend.identity.infrastructure.device;

import com.donts.backend.identity.application.device.dto.DeviceIdentityProperties;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;

@Configuration
@EnableConfigurationProperties(DeviceIdentityProperties.class)
public class DeviceConfiguration {}
