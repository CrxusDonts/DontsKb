package com.donts.backend.identity.infrastructure.session;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import cn.dev33.satoken.SaManager;
import cn.dev33.satoken.config.SaTokenConfig;
import cn.dev33.satoken.context.SaHolder;
import cn.dev33.satoken.context.SaTokenContext;
import cn.dev33.satoken.context.SaTokenContextForThreadLocal;
import cn.dev33.satoken.context.mock.SaRequestForMock;
import cn.dev33.satoken.context.mock.SaResponseForMock;
import cn.dev33.satoken.context.mock.SaStorageForMock;
import cn.dev33.satoken.dao.SaTokenDao;
import cn.dev33.satoken.dao.SaTokenDaoDefaultImpl;
import cn.dev33.satoken.exception.NotLoginException;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class SaTokenSessionsTest {
  private SaTokenDao previousDao;
  private SaTokenContext previousContext;
  private SaTokenConfig previousConfig;
  private CountingSaTokenDao countingDao;
  private SaTokenSessions sessions;
  private SaTokenExecutionIdentity executionIdentity;

  @BeforeEach
  void setUp() {
    previousDao = SaManager.getSaTokenDao();
    previousContext = SaManager.getSaTokenContext();
    previousConfig = SaManager.getConfig();

    countingDao = new CountingSaTokenDao();
    SaTokenConfig config = new SaTokenConfig();
    config.setTokenName("Authorization");
    config.setTokenPrefix("Bearer");
    config.setIsReadHeader(true);
    config.setIsReadBody(false);
    config.setIsReadCookie(false);
    config.setIsWriteHeader(false);
    config.setIsPrint(false);
    config.setIsLog(false);

    SaManager.setConfig(config);
    SaManager.setSaTokenDao(countingDao);
    SaManager.setSaTokenContext(new SaTokenContextForThreadLocal());

    sessions = new SaTokenSessions();
    executionIdentity = new SaTokenExecutionIdentity(sessions);
  }

  @AfterEach
  void tearDown() {
    SaTokenContext current = SaManager.getSaTokenContext();
    if (current != null && current.isValid()) {
      current.clearContext();
    }
    countingDao.destroy();
    SaManager.setSaTokenDao(previousDao);
    SaManager.setSaTokenContext(previousContext);
    SaManager.setConfig(previousConfig);
  }

  @Test
  void cachesVerifiedActorWithinSingleRequestAndRevalidatesAcrossRequests() {
    bindRequest(null);
    String token = sessions.login("user-1");
    SaHolder.getContext().clearContext();

    // 第一个请求：拦截器 + Controller + ExecutionIdentity.capture() 共仅触发 1 次 token 存储读取。
    bindRequest("Bearer " + token);
    countingDao.resetReads();
    assertThat(sessions.requireUserId()).isEqualTo("user-1");
    assertThat(sessions.currentUserId()).isEqualTo("user-1");
    String digest = sessions.currentTokenDigest();
    SessionReference reference = executionIdentity.capture();
    assertThat(reference).isEqualTo(new SessionReference("user-1", digest));
    assertThat(countingDao.getCount()).isEqualTo(1);
    SaHolder.getContext().clearContext();

    // 第二个新请求：重新读取存储，不跨请求缓存鉴权结果。
    bindRequest("Bearer " + token);
    countingDao.resetReads();
    assertThat(sessions.requireUserId()).isEqualTo("user-1");
    assertThat(countingDao.getCount()).isEqualTo(1);
    SaHolder.getContext().clearContext();
  }

  @Test
  void logoutClearsRequestCacheAndSubsequentRequestsRejectRevokedToken() {
    bindRequest(null);
    String token = sessions.login("user-2");
    SaHolder.getContext().clearContext();

    bindRequest("Bearer " + token);
    assertThat(sessions.requireUserId()).isEqualTo("user-2");
    sessions.logout();
    assertThatThrownBy(() -> sessions.requireUserId()).isInstanceOf(NotLoginException.class);
    SaHolder.getContext().clearContext();

    bindRequest("Bearer " + token);
    assertThatThrownBy(() -> sessions.requireUserId()).isInstanceOf(NotLoginException.class);
    assertThatThrownBy(() -> executionIdentity.capture()).isInstanceOf(NotLoginException.class);
    SaHolder.getContext().clearContext();
  }

  @Test
  void missingContextFallsBackSafelyWithoutThrowingContextError() {
    assertThat(sessions.currentTokenDigest()).isNull();
    sessions.clearCurrentRequestCache();
  }

  @Test
  void renewCurrentTreatsConcurrentRemovedAccountSessionAsUnrenewedInsteadOfThrowing() {
    bindRequest(null);
    String token = sessions.login("user-3");
    SaHolder.getContext().clearContext();

    // 模拟并发登出/撤销先移除了 Account-Session 而 token 映射尚未清除的中间竞态。
    countingDao.deleteSession("Authorization:login:session:user-3");
    bindRequest("Bearer " + token);
    assertThat(sessions.renewCurrent(3600)).isFalse();
    assertThat(sessions.currentTokenDigest()).isNotNull();
    SaHolder.getContext().clearContext();
  }

  private static void bindRequest(String authorizationHeader) {
    SaRequestForMock request = new SaRequestForMock();
    if (authorizationHeader != null) {
      request.headerMap.put("Authorization", authorizationHeader);
    }
    SaHolder.getContext().setContext(request, new SaResponseForMock(), new SaStorageForMock());
  }

  private static final class CountingSaTokenDao extends SaTokenDaoDefaultImpl {
    private final AtomicInteger reads = new AtomicInteger();

    @Override
    public String get(String key) {
      reads.incrementAndGet();
      return super.get(key);
    }

    int getCount() {
      return reads.get();
    }

    void resetReads() {
      reads.set(0);
    }
  }
}
