package com.donts.backend.asset.infrastructure.storage;

import com.donts.backend.asset.domain.storage.DirectUploadStorage;
import com.donts.backend.asset.domain.storage.ObjectStorage;
import com.donts.backend.asset.domain.storage.PresignedReadStorage;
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
import software.amazon.awssdk.services.s3.S3ClientBuilder;
import software.amazon.awssdk.services.s3.S3Configuration;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;

@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(S3StorageProperties.class)
@ConditionalOnProperty(prefix = "backend.asset", name = "enabled", havingValue = "true")
public class AssetStorageConfiguration {
  @Bean(destroyMethod = "close")
  S3Client assetS3Client(S3StorageProperties properties) {
    URI endpoint = properties.validatedEndpoint();
    // 只用显式静态凭据，不访问默认凭据链；条件新建对象不隐式重试。
    S3ClientBuilder client =
        S3Client.builder()
            .endpointOverride(endpoint)
            .region(Region.of(properties.getRegion()))
            .forcePathStyle(true);
    AwsBasicCredentials credentials =
        AwsBasicCredentials.create(properties.getAccessKey(), properties.getSecretKey());
    StaticCredentialsProvider credentialsProvider = StaticCredentialsProvider.create(credentials);
    client.credentialsProvider(credentialsProvider);
    UrlConnectionHttpClient.Builder httpClient =
        UrlConnectionHttpClient.builder()
            .connectionTimeout(Duration.ofSeconds(5))
            .socketTimeout(Duration.ofSeconds(30));
    client.httpClientBuilder(httpClient);
    ClientOverrideConfiguration.Builder configuration =
        ClientOverrideConfiguration.builder()
            .apiCallTimeout(Duration.ofSeconds(60))
            .apiCallAttemptTimeout(Duration.ofSeconds(50));
    StandardRetryStrategy retryStrategy = StandardRetryStrategy.builder().maxAttempts(1).build();
    ClientOverrideConfiguration overrides = configuration.retryStrategy(retryStrategy).build();
    return client.overrideConfiguration(overrides).build();
  }

  @Bean(destroyMethod = "close")
  S3Presigner assetS3Presigner(S3StorageProperties properties) {
    // 签名端点与内部网络访问分开配置，禁止签名后替换 Host 导致无效或越权地址。
    URI endpoint = properties.validatedUploadEndpoint();
    S3Presigner.Builder presigner =
        S3Presigner.builder().endpointOverride(endpoint).region(Region.of(properties.getRegion()));
    AwsBasicCredentials credentials =
        AwsBasicCredentials.create(properties.getAccessKey(), properties.getSecretKey());
    StaticCredentialsProvider credentialsProvider = StaticCredentialsProvider.create(credentials);
    presigner.credentialsProvider(credentialsProvider);
    S3Configuration configuration = S3Configuration.builder().pathStyleAccessEnabled(true).build();
    return presigner.serviceConfiguration(configuration).build();
  }

  @Bean
  DirectUploadStorage assetDirectUploadStorage(
      S3Client assetS3Client, S3Presigner assetS3Presigner, S3StorageProperties properties) {
    return new S3DirectUploadStorage(assetS3Client, assetS3Presigner, properties.getBucket());
  }

  @Bean
  ObjectStorage assetObjectStorage(S3Client assetS3Client, S3StorageProperties properties) {
    return new S3ObjectStorage(assetS3Client, properties.getBucket());
  }

  @Bean
  PresignedReadStorage assetPresignedReadStorage(
      S3Presigner assetS3Presigner, S3StorageProperties properties) {
    return new S3PresignedReads(assetS3Presigner, properties.getBucket());
  }
}
