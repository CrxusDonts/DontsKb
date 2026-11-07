package com.donts.backend.asset.infrastructure.storage;

import com.donts.backend.asset.domain.storage.ObjectStorage;
import java.net.URI;
import java.time.Duration;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.client.config.ClientOverrideConfiguration;
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.retries.StandardRetryStrategy;
import software.amazon.awssdk.services.s3.S3Client;

@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(S3StorageProperties.class)
@ConditionalOnProperty(prefix = "backend.asset", name = "enabled", havingValue = "true")
public class S3Configuration {
  @Bean(destroyMethod = "close")
  S3Client assetS3Client(S3StorageProperties properties) {
    URI endpoint = properties.validatedEndpoint();
    // 只用显式静态凭据，不访问默认凭据链；条件新建对象不隐式重试。
    return S3Client.builder()
        .endpointOverride(endpoint)
        .region(Region.of(properties.getRegion()))
        .forcePathStyle(true)
        .credentialsProvider(
            StaticCredentialsProvider.create(
                AwsBasicCredentials.create(properties.getAccessKey(), properties.getSecretKey())))
        .httpClientBuilder(
            UrlConnectionHttpClient.builder()
                .connectionTimeout(Duration.ofSeconds(5))
                .socketTimeout(Duration.ofSeconds(30)))
        .overrideConfiguration(
            ClientOverrideConfiguration.builder()
                .apiCallTimeout(Duration.ofSeconds(60))
                .apiCallAttemptTimeout(Duration.ofSeconds(50))
                .retryStrategy(StandardRetryStrategy.builder().maxAttempts(1).build())
                .build())
        .build();
  }

  @Bean
  ObjectStorage assetObjectStorage(S3Client assetS3Client, S3StorageProperties properties) {
    return new S3ObjectStorage(assetS3Client, properties.getBucket());
  }
}
