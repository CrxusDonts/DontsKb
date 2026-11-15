package com.donts.backend.identity.api;

/**
 * 提供经过服务端会话认证的当前操作者。
 */
public interface CurrentActor {
  String requireUserId();
}
