# GCP Cloud Run OpenAI Reverse Proxy (`ops/gcp-openai-proxy`)

轻量级 Go 反向代理，部署在 GCP Cloud Run `us-west1`（美西），作为 Cloudflare 代理的上游出口转发至 `https://api.openai.com`。

## 行为与约束

- **代理目标**：透传请求方法、路径、查询串、请求体与上游请求头（如 `Authorization`、`OpenAI-Organization`、`OpenAI-Project`）至 `UPSTREAM_BASE_URL`（默认 `https://api.openai.com`）。
- **零缓冲 SSE 流式**：`httputil.ReverseProxy.FlushInterval = -1`，关闭传输层自动 gzip，并对 `text/event-stream` 响应附带 `X-Accel-Buffering: no`。
- **长思考模型超时**：服务端读写不设短超时，上游 `ResponseHeaderTimeout = 0`，部署时配置 Cloud Run `--timeout=3600`。
- **复用鉴权**：校验请求头 `X-Proxy-Authorization: Bearer <PROXY_AUTH_TOKEN>`（可通过 `PROXY_AUTH_HEADER` 覆盖，密钥通过环境变量 `PROXY_AUTH_TOKEN` 注入，不硬编码）。校验使用 SHA-256 + 常量时间比对，失败或重复头返回 `403`，未配置密钥返回 `503`；校验通过后在转发前移除该头。
- **来源隐藏**：转发前剥离 `X-Forwarded-*`、`X-Real-IP`、`Forwarded`、`True-Client-IP`、`CF-*`、`X-Cloud-Trace-Context`、`Traceparent`、`X-Goog-*`、`Cookie` 及逐跳头，且不调用 `SetXForwarded()`。

## 本地测试

```bash
cd ops/gcp-openai-proxy
go test -v -race ./...
go vet ./...
```

## 部署到 Cloud Run（us-west1）

```bash
# 1. 本地构建 linux/amd64 镜像并推送至 Artifact Registry
PROJECT_ID="$(gcloud config get-value project)"
IMAGE="us-west1-docker.pkg.dev/${PROJECT_ID}/cloud-run-source-deploy/openai-proxy:v1"
gcloud auth configure-docker us-west1-docker.pkg.dev --quiet
docker build --platform linux/amd64 -t "$IMAGE" ops/gcp-openai-proxy
docker push "$IMAGE"

# 2. 从 backend/agent-model.env 读取 PROXY_AUTH_TOKEN 写入临时 0600 文件，避免凭据出现在命令行参数或历史中
ENV_FILE="$(mktemp)"
chmod 600 "$ENV_FILE"
trap 'rm -f "$ENV_FILE"' EXIT
python3 - <<'PY' > "$ENV_FILE"
import json
for line in open("backend/agent-model.env", encoding="utf-8"):
    line = line.strip()
    if line.startswith("PROXY_AUTH_TOKEN="):
        token = line.split("=", 1)[1].strip().strip('"').strip("'")
        print(f"PROXY_AUTH_TOKEN: {json.dumps(token)}")
        break
PY

# 3. 部署到 Cloud Run
gcloud run deploy openai-proxy \
  --image "$IMAGE" \
  --region us-west1 \
  --allow-unauthenticated \
  --timeout 3600 \
  --cpu 1 \
  --memory 256Mi \
  --min-instances 0 \
  --max-instances 10 \
  --concurrency 80 \
  --env-vars-file "$ENV_FILE"
```
