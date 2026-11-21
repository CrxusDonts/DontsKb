package com.donts.backend.agent.infrastructure.skill;

import com.donts.backend.agent.application.skill.SkillContentValidator;
import com.donts.backend.agent.application.skill.port.SkillUrlFetcher;
import com.donts.backend.agent.infrastructure.mcp.transport.McpEndpointPolicy;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.Proxy;
import java.net.Socket;
import java.net.URI;
import java.net.URLEncoder;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import lombok.RequiredArgsConstructor;
import org.apache.hc.client5.http.DnsResolver;
import org.apache.hc.client5.http.SchemePortResolver;
import org.apache.hc.client5.http.classic.methods.HttpGet;
import org.apache.hc.client5.http.config.ConnectionConfig;
import org.apache.hc.client5.http.config.RequestConfig;
import org.apache.hc.client5.http.config.TlsConfig;
import org.apache.hc.client5.http.impl.DefaultSchemePortResolver;
import org.apache.hc.client5.http.impl.classic.CloseableHttpClient;
import org.apache.hc.client5.http.impl.classic.HttpClientBuilder;
import org.apache.hc.client5.http.impl.classic.HttpClients;
import org.apache.hc.client5.http.impl.io.DefaultHttpClientConnectionOperator;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManager;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManagerBuilder;
import org.apache.hc.client5.http.impl.routing.DefaultRoutePlanner;
import org.apache.hc.client5.http.io.HttpClientConnectionOperator;
import org.apache.hc.client5.http.ssl.TlsSocketStrategy;
import org.apache.hc.core5.http.ClassicHttpResponse;
import org.apache.hc.core5.http.config.Lookup;
import org.apache.hc.core5.http.config.RegistryBuilder;
import org.apache.hc.core5.http.io.SocketConfig;
import org.apache.hc.core5.io.CloseMode;
import org.apache.hc.core5.util.Timeout;
import org.springframework.stereotype.Component;

/**
 * 复用 McpEndpointPolicy 的 SSRF 防护与 DNS 固定连接抓取公开 HTTPS 技能链接与 GitHub 仓库归档。
 * 禁重定向、禁代理、强制响应体硬上限，支持 owner/repo、GitHub 仓库根地址、tree/blob 链接、.zip 与 SKILL.md 直链。
 */
@Component
@RequiredArgsConstructor
public class PinnedSkillUrlFetcher implements SkillUrlFetcher {
  /** 最大 URL 字符长度。 */
  private static final int MAX_URL_LENGTH = 1024;

  /** 单文件 SKILL.md 远程响应体硬上限：512 KiB。 */
  public static final int MAX_RESPONSE_BYTES = 512 * 1024;

  /** 远程 ZIP 或 GitHub 仓库归档响应体硬上限：32 MiB。 */
  public static final int MAX_ARCHIVE_RESPONSE_BYTES = 32 * 1024 * 1024;

  /** 单文件连接与读取总超时：15 秒。 */
  private static final Timeout TEXT_TIMEOUT = Timeout.ofSeconds(15);

  /** 仓库归档连接与读取总超时：30 秒。 */
  private static final Timeout ARCHIVE_TIMEOUT = Timeout.ofSeconds(30);

  /** 远程归档短时缓存有效期（毫秒）：2 分钟，避免预览后安装重复下载大型仓库。 */
  private static final long ARCHIVE_CACHE_TTL_MS = 120_000L;

  /** 远程归档短时缓存最多条数。 */
  private static final int ARCHIVE_CACHE_MAX_ENTRIES = 3;

  /** 远程归档短时缓存总字节上限：48 MiB。 */
  private static final long ARCHIVE_CACHE_MAX_BYTES = 48L * 1024 * 1024;

  /** GitHub 默认分支引用。 */
  private static final String DEFAULT_GITHUB_REF = "HEAD";

  /** GitHub owner/repo 简写匹配模式。 */
  private static final Pattern GITHUB_SHORTHAND_PATTERN =
      Pattern.compile("^([A-Za-z0-9][A-Za-z0-9_.-]{0,99})/([A-Za-z0-9_.-]{1,100})$");

  /** GitHub 仓库根链接匹配模式。 */
  private static final Pattern GITHUB_REPO_PATTERN =
      Pattern.compile("^https://github\\.com/([^/?#]+)/([^/?#]+?)(?:\\.git)?/?(?:[?#].*)?$");

  /** GitHub tree 目录链接匹配模式。 */
  private static final Pattern GITHUB_TREE_PATTERN =
      Pattern.compile(
          "^https://github\\.com/([^/?#]+)/([^/?#]+)/tree/([^/?#]+)(?:/([^?#]*))?(?:[?#].*)?$");

  /** GitHub blob 文件链接匹配模式。 */
  private static final Pattern GITHUB_BLOB_PATTERN =
      Pattern.compile(
          "^https://github\\.com/([^/?#]+)/([^/?#]+)/blob/([^/?#]+)/([^?#]+)(?:[?#].*)?$");

  /** 合法 GitHub owner/repo/ref 段校验模式。 */
  private static final Pattern SAFE_GITHUB_SEGMENT =
      Pattern.compile("^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$");

  /** 技能导入配置（控制是否允许回环 HTTP 测试端点）。 */
  private final AgentSkillProperties properties;

  /** 仅用于公开远程归档的短时有界 LRU 缓存（在 SSRF 校验之后命中）。 */
  private final Map<String, CachedArchive> archiveCache = new LinkedHashMap<>(8, 0.75f, true);

  @Override
  public FetchedSkillSource fetchSource(String rawUrl) {
    return fetchSource(rawUrl, null);
  }

  @Override
  public FetchedSkillSource fetchSource(String rawUrl, OutboundProxy proxy) {
    ResolvedUrlTarget target = resolveTarget(rawUrl);
    boolean allowLocal = properties.isAllowLoopbackHttp();
    URI requestUri;
    InetAddress[] addresses;
    String bearerToken = null;
    String cacheKey;
    if (proxy == null) {
      requestUri = McpEndpointPolicy.parse(target.fetchUrl(), allowLocal);
      addresses = resolveApprovedAddresses(target.fetchUrl(), allowLocal);
      cacheKey = "direct:" + target.fetchUrl();
    } else {
      McpEndpointPolicy.validateTargetWithoutDns(target.fetchUrl(), allowLocal);
      String cleanEndpoint =
          McpEndpointPolicy.normalizeBaseEndpoint(proxy.endpointUrl(), allowLocal);
      String token = proxy.bearerToken();
      if (token == null || token.isBlank() || hasUnsafeHeaderChars(token)) {
        throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
      }
      bearerToken = token.strip();
      addresses = resolveApprovedAddresses(cleanEndpoint, allowLocal);
      requestUri = buildProxyFetchUri(cleanEndpoint, target.fetchUrl());
      cacheKey = "proxy:" + cleanEndpoint + ":" + sha256Hex(bearerToken) + ":" + target.fetchUrl();
    }

    if (target.archive() && !allowLocal) {
      byte[] cached = lookupCachedArchive(cacheKey);
      if (cached != null) {
        return toArchiveSource(target, cached);
      }
    }

    int maxBytes = target.archive() ? MAX_ARCHIVE_RESPONSE_BYTES : MAX_RESPONSE_BYTES;
    Timeout timeout = target.archive() ? ARCHIVE_TIMEOUT : TEXT_TIMEOUT;
    String acceptHeader =
        target.archive()
            ? "application/zip, application/octet-stream;q=0.9, */*;q=0.1"
            : "text/markdown, text/plain;q=0.9, */*;q=0.1";
    byte[] bytes =
        executePinnedGet(requestUri, addresses, acceptHeader, maxBytes, timeout, bearerToken);

    if (target.archive()) {
      if (!allowLocal) {
        storeCachedArchive(cacheKey, bytes);
      }
      return toArchiveSource(target, bytes);
    }
    String content = SkillContentValidator.decodeUtf8Strict(bytes);
    return new FetchedSkillSource.SingleFile(target.canonicalUrl(), content);
  }

  /** 校验并重写 GitHub blob 链接为 raw.githubusercontent.com 直链。 */
  public static String rewriteUrl(String rawUrl) {
    String trimmed = requireBoundedInput(rawUrl);
    Matcher matcher = GITHUB_BLOB_PATTERN.matcher(trimmed);
    if (matcher.matches()) {
      String owner = requireSafeGitHubSegment(matcher.group(1));
      String repo = requireSafeGitHubSegment(stripDotGit(matcher.group(2)));
      String ref = requireSafeGitHubSegment(matcher.group(3));
      String filePath = trimSlashes(matcher.group(4));
      return "https://raw.githubusercontent.com/" + owner + "/" + repo + "/" + ref + "/" + filePath;
    }
    return trimmed;
  }

  /**
   * 解析用户输入的技能链接（支持 owner/repo、GitHub 仓库/tree/blob、.zip 及 SKILL.md 直链）。
   *
   * @param rawUrl 用户原始输入
   * @return 规范化后的目标描述与实际抓取地址
   */
  public static ResolvedUrlTarget resolveTarget(String rawUrl) {
    String trimmed = requireBoundedInput(rawUrl);

    Matcher shorthand = GITHUB_SHORTHAND_PATTERN.matcher(trimmed);
    if (shorthand.matches()) {
      return buildGitHubArchiveTarget(
          shorthand.group(1), shorthand.group(2), DEFAULT_GITHUB_REF, "", null);
    }

    Matcher repoMatch = GITHUB_REPO_PATTERN.matcher(trimmed);
    if (repoMatch.matches()) {
      return buildGitHubArchiveTarget(
          repoMatch.group(1), repoMatch.group(2), DEFAULT_GITHUB_REF, "", null);
    }

    Matcher treeMatch = GITHUB_TREE_PATTERN.matcher(trimmed);
    if (treeMatch.matches()) {
      String subpath = trimSlashes(treeMatch.group(4));
      return buildGitHubArchiveTarget(
          treeMatch.group(1), treeMatch.group(2), treeMatch.group(3), subpath, null);
    }

    Matcher blobMatch = GITHUB_BLOB_PATTERN.matcher(trimmed);
    if (blobMatch.matches()) {
      return resolveGitHubBlobTarget(
          blobMatch.group(1), blobMatch.group(2), blobMatch.group(3), blobMatch.group(4));
    }

    boolean isZipUrl = isZipPathUrl(trimmed);
    String sourceType = isZipUrl ? "zip_url" : "direct_url";
    return new ResolvedUrlTarget(sourceType, trimmed, trimmed, null, null, null, "", isZipUrl);
  }

  private static ResolvedUrlTarget resolveGitHubBlobTarget(
      String rawOwner, String rawRepo, String rawRef, String rawFilePath) {
    String owner = requireSafeGitHubSegment(rawOwner);
    String repo = requireSafeGitHubSegment(stripDotGit(rawRepo));
    String ref = requireSafeGitHubSegment(rawRef);
    String filePath = trimSlashes(rawFilePath);
    if (filePath.isEmpty()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if ("SKILL.md".equals(filePath) || filePath.endsWith("/SKILL.md")) {
      String subpath =
          "SKILL.md".equals(filePath)
              ? ""
              : filePath.substring(0, filePath.length() - "/SKILL.md".length());
      String canonical =
          "https://github.com/" + owner + "/" + repo + "/blob/" + ref + "/" + filePath;
      return buildGitHubArchiveTarget(owner, repo, ref, subpath, canonical);
    }
    String rawUrl =
        "https://raw.githubusercontent.com/" + owner + "/" + repo + "/" + ref + "/" + filePath;
    return new ResolvedUrlTarget("direct_url", rawUrl, rawUrl, null, null, null, "", false);
  }

  private static ResolvedUrlTarget buildGitHubArchiveTarget(
      String rawOwner, String rawRepo, String rawRef, String subpath, String canonicalOverride) {
    String owner = requireSafeGitHubSegment(rawOwner);
    String repo = requireSafeGitHubSegment(stripDotGit(rawRepo));
    String ref = requireSafeGitHubSegment(rawRef);
    String cleanSubpath = trimSlashes(subpath);
    String fetchUrl = "https://codeload.github.com/" + owner + "/" + repo + "/zip/" + ref;
    String canonical =
        canonicalOverride != null
            ? canonicalOverride
            : buildCanonicalGitHubUrl(owner, repo, ref, cleanSubpath);
    return new ResolvedUrlTarget(
        "github_repo", canonical, fetchUrl, owner, repo, ref, cleanSubpath, true);
  }

  private static String buildCanonicalGitHubUrl(
      String owner, String repo, String ref, String subpath) {
    String base = "https://github.com/" + owner + "/" + repo;
    if (DEFAULT_GITHUB_REF.equals(ref) && subpath.isEmpty()) {
      return base;
    }
    if (subpath.isEmpty()) {
      return base + "/tree/" + ref;
    }
    return base + "/tree/" + ref + "/" + subpath;
  }

  private static String requireBoundedInput(String rawUrl) {
    if (rawUrl == null || rawUrl.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String trimmed = rawUrl.strip();
    if (trimmed.length() > MAX_URL_LENGTH) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return trimmed;
  }

  private static String stripDotGit(String repo) {
    return repo.endsWith(".git") && repo.length() > 4 ? repo.substring(0, repo.length() - 4) : repo;
  }

  private static String requireSafeGitHubSegment(String segment) {
    if (segment == null
        || ".".equals(segment)
        || "..".equals(segment)
        || !SAFE_GITHUB_SEGMENT.matcher(segment).matches()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return segment;
  }

  private static String trimSlashes(String value) {
    if (value == null || value.isBlank()) {
      return "";
    }
    String result = value.strip();
    while (result.startsWith("/")) {
      result = result.substring(1);
    }
    while (result.endsWith("/")) {
      result = result.substring(0, result.length() - 1);
    }
    return result;
  }

  private static boolean isZipPathUrl(String url) {
    try {
      URI parsed = URI.create(url);
      String path = parsed.getPath();
      return path != null && path.toLowerCase(Locale.ROOT).endsWith(".zip");
    } catch (RuntimeException ignored) {
      return false;
    }
  }

  private static InetAddress[] resolveApprovedAddresses(String targetUrl, boolean allowLocal) {
    try {
      return McpEndpointPolicy.addresses(targetUrl, allowLocal);
    } catch (UnknownHostException unknown) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private static FetchedSkillSource.Archive toArchiveSource(
      ResolvedUrlTarget target, byte[] bytes) {
    return new FetchedSkillSource.Archive(
        target.sourceType(),
        target.canonicalUrl(),
        target.githubOwner(),
        target.githubRepo(),
        target.githubRef(),
        target.subpathFilter(),
        bytes);
  }

  private byte[] executePinnedGet(
      URI uri,
      InetAddress[] addresses,
      String acceptHeader,
      int maxBytes,
      Timeout timeout,
      String bearerToken) {
    PoolingHttpClientConnectionManager manager =
        buildPinnedManager(uri.getHost(), addresses, timeout);
    HttpClientBuilder clientBuilder =
        HttpClients.custom()
            .setConnectionManager(manager)
            .setRoutePlanner(new DefaultRoutePlanner(DefaultSchemePortResolver.INSTANCE))
            .disableAutomaticRetries()
            .disableRedirectHandling()
            .disableCookieManagement()
            .disableAuthCaching()
            .disableConnectionState();
    RequestConfig requestConfig =
        RequestConfig.custom()
            .setAuthenticationEnabled(false)
            .setRedirectsEnabled(false)
            .setProtocolUpgradeEnabled(false)
            .setConnectionRequestTimeout(timeout)
            .setResponseTimeout(timeout)
            .build();
    CloseableHttpClient client = clientBuilder.setDefaultRequestConfig(requestConfig).build();
    try {
      HttpGet request = new HttpGet(uri);
      request.setHeader("Accept", acceptHeader);
      request.setHeader("User-Agent", "DontsKb-SkillImport/1.0");
      if (bearerToken != null) {
        request.setHeader("Authorization", "Bearer " + bearerToken);
      }
      try (ClassicHttpResponse response = client.executeOpen(null, request, null)) {
        int status = response.getCode();
        if (status < 200 || status >= 300) {
          if (status >= 500) {
            throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
          }
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
        return readBoundedResponse(response, maxBytes);
      }
    } catch (BusinessException expected) {
      throw expected;
    } catch (IOException transport) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    } finally {
      client.close(CloseMode.IMMEDIATE);
      manager.close(CloseMode.IMMEDIATE);
    }
  }

  private static byte[] readBoundedResponse(ClassicHttpResponse response, int maxBytes)
      throws IOException {
    if (response.getEntity() == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    try (InputStream input = response.getEntity().getContent()) {
      ByteArrayOutputStream out = new ByteArrayOutputStream();
      byte[] chunk = new byte[8192];
      int read;
      int total = 0;
      while ((read = input.read(chunk)) != -1) {
        total += read;
        if (total > maxBytes) {
          throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
        }
        out.write(chunk, 0, read);
      }
      return out.toByteArray();
    }
  }

  private synchronized byte[] lookupCachedArchive(String fetchUrl) {
    long now = System.currentTimeMillis();
    evictExpiredLocked(now);
    CachedArchive cached = archiveCache.get(fetchUrl);
    if (cached == null) {
      return null;
    }
    return cached.bytes();
  }

  private synchronized void storeCachedArchive(String fetchUrl, byte[] bytes) {
    if (bytes.length > ARCHIVE_CACHE_MAX_BYTES) {
      return;
    }
    long now = System.currentTimeMillis();
    evictExpiredLocked(now);
    archiveCache.put(fetchUrl, new CachedArchive(bytes, now + ARCHIVE_CACHE_TTL_MS));
    while (archiveCache.size() > ARCHIVE_CACHE_MAX_ENTRIES
        || cachedArchiveBytesLocked() > ARCHIVE_CACHE_MAX_BYTES) {
      Iterator<String> oldest = archiveCache.keySet().iterator();
      if (!oldest.hasNext()) {
        break;
      }
      oldest.next();
      oldest.remove();
    }
  }

  private void evictExpiredLocked(long now) {
    archiveCache.entrySet().removeIf(entry -> entry.getValue().expiresAtMs() <= now);
  }

  private long cachedArchiveBytesLocked() {
    long total = 0L;
    for (CachedArchive entry : archiveCache.values()) {
      total += entry.bytes().length;
    }
    return total;
  }

  private static URI buildProxyFetchUri(String cleanEndpoint, String targetFetchUrl) {
    String encoded = URLEncoder.encode(targetFetchUrl, StandardCharsets.UTF_8).replace("+", "%20");
    return URI.create(cleanEndpoint + "/fetch?url=" + encoded);
  }

  private static boolean hasUnsafeHeaderChars(String token) {
    return token.codePoints().anyMatch(Character::isISOControl);
  }

  private static String sha256Hex(String value) {
    try {
      return HexFormat.of()
          .formatHex(
              MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException impossible) {
      throw new IllegalStateException(impossible);
    }
  }

  private static String stripBrackets(String host) {
    if (host != null && host.startsWith("[") && host.endsWith("]") && host.length() > 2) {
      return host.substring(1, host.length() - 1);
    }
    return host;
  }

  private static PoolingHttpClientConnectionManager buildPinnedManager(
      String host, InetAddress[] approved, Timeout timeout) {
    String expectedHost = stripBrackets(host);
    DnsResolver pinned =
        new DnsResolver() {
          @Override
          public InetAddress[] resolve(String requested) throws UnknownHostException {
            if (!stripBrackets(requested).equalsIgnoreCase(expectedHost)) {
              throw new UnknownHostException("Unapproved host");
            }
            return approved.clone();
          }

          @Override
          public String resolveCanonicalHostname(String requested) throws UnknownHostException {
            if (!stripBrackets(requested).equalsIgnoreCase(expectedHost)) {
              throw new UnknownHostException("Unapproved host");
            }
            return expectedHost;
          }
        };
    PoolingHttpClientConnectionManagerBuilder builder =
        new PoolingHttpClientConnectionManagerBuilder() {
          @Override
          protected HttpClientConnectionOperator createConnectionOperator(
              SchemePortResolver scheme, DnsResolver dns, TlsSocketStrategy tls) {
            Lookup<TlsSocketStrategy> tlsStrategies =
                RegistryBuilder.<TlsSocketStrategy>create().register("https", tls).build();
            return new DefaultHttpClientConnectionOperator(
                proxy -> new Socket(Proxy.NO_PROXY), scheme, dns, tlsStrategies);
          }
        };
    builder.setDnsResolver(pinned).setMaxConnTotal(1).setMaxConnPerRoute(1);
    ConnectionConfig connectionConfig =
        ConnectionConfig.custom().setConnectTimeout(timeout).setSocketTimeout(timeout).build();
    builder.setDefaultConnectionConfig(connectionConfig);
    SocketConfig socketConfig = SocketConfig.custom().setSoTimeout(timeout).build();
    builder.setDefaultSocketConfig(socketConfig);
    TlsConfig tlsConfig = TlsConfig.custom().setHandshakeTimeout(timeout).build();
    return builder.setDefaultTlsConfig(tlsConfig).build();
  }

  /**
   * 远程归档短时缓存项。
   *
   * @param bytes 原始归档字节
   * @param expiresAtMs 过期时间戳（毫秒）
   */
  private record CachedArchive(byte[] bytes, long expiresAtMs) {}

  /**
   * 链接规范化与来源分类结果。
   *
   * @param sourceType 来源识别类型（github_repo、zip_url 或 direct_url）
   * @param canonicalUrl 规范化后的公开地址
   * @param fetchUrl 实际发起 HTTP GET 的目标地址
   * @param githubOwner GitHub 仓库拥有者（非 GitHub 源为 null）
   * @param githubRepo GitHub 仓库名（非 GitHub 源为 null）
   * @param githubRef GitHub 分支/标签/提交引用（非 GitHub 源为 null）
   * @param subpathFilter 子目录过滤路径（无过滤为 ""）
   * @param archive 是否按 ZIP 归档下载并扫描
   */
  public record ResolvedUrlTarget(
      String sourceType,
      String canonicalUrl,
      String fetchUrl,
      String githubOwner,
      String githubRepo,
      String githubRef,
      String subpathFilter,
      boolean archive) {}
}
