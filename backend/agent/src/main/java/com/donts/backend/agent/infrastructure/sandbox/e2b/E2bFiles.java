package com.donts.backend.agent.infrastructure.sandbox.e2b;

import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import io.agentscope.extensions.sandbox.e2b.E2bSandboxState;
import java.io.IOException;
import lombok.RequiredArgsConstructor;
import okhttp3.*;

/**
 * 通用原生字节传输；API Key永不发往实例，读取不经过SDK stdout。
 */
@RequiredArgsConstructor
public final class E2bFiles {
  /**
   * 远端工作区普通执行用户。
   */
  public static final String USER = "user";

  /**
   * 仅用于只读材料投影的远端特权用户。
   */
  public static final String ROOT_USER = "root";

  /**
   * 当前SDK的受控连接状态，仅内存持有。
   */
  private final E2bSandboxState state;

  /**
   * 单会话取消和超时范围。
   */
  private final OkHttpClient http;

  /**
   * 调用方冻结的字节预算。
   */
  private final int maximumBytes;

  public void write(String path, String user, byte[] bytes) throws IOException {
    if (bytes == null || bytes.length > maximumBytes) {
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_FILE_LIMIT);
    }
    RequestBody data = RequestBody.create(bytes, MediaType.get("application/octet-stream"));
    MultipartBody multipart =
        new MultipartBody.Builder()
            .setType(MultipartBody.FORM)
            .addFormDataPart("file", path, data)
            .build();
    Request request = file(path, user).post(multipart).build();
    exchange(request);
  }

  public byte[] read(String path, String user) throws IOException {
    Request request = file(path, user).get().build();
    return exchange(request);
  }

  private Request.Builder file(String path, String user) {
    if (state.getSandboxId() == null
        || !state.getSandboxId().matches("[a-zA-Z0-9_-]{1,100}")
        || !"e2b.app".equals(state.getSandboxDomain())
        || state.getEnvdAccessToken() == null
        || state.getEnvdAccessToken().isBlank()
        || !(USER.equals(user) || ROOT_USER.equals(user))
        || path == null
        || !path.startsWith("/")
        || path.indexOf('\0') >= 0) {
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_STATE_INVALID);
    }
    HttpUrl url =
        new HttpUrl.Builder()
            .scheme("https")
            .host("49983-" + state.getSandboxId() + ".e2b.app")
            .addPathSegment("files")
            .addQueryParameter("path", path)
            .addQueryParameter("username", user)
            .build();
    return new Request.Builder()
        .url(url)
        .header("X-Access-Token", state.getEnvdAccessToken())
        .header("E2b-Sandbox-Id", state.getSandboxId())
        .header("E2b-Sandbox-Port", "49983");
  }

  private byte[] exchange(Request request) throws IOException {
    try (Response response = http.newCall(request).execute()) {
      if (!response.isSuccessful() || response.body() == null) {
        throw new SandboxFailure(SandboxFailureCode.WORKSPACE_TRANSFER_UNCONFIRMED);
      }
      byte[] bytes = response.body().byteStream().readNBytes(maximumBytes + 1);
      if (bytes.length > maximumBytes) {
        throw new SandboxFailure(SandboxFailureCode.WORKSPACE_FILE_LIMIT);
      }
      return bytes;
    }
  }
}
