package main

import (
	"bufio"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

const testAuthToken = "test-proxy-token-9f8e7d6c5b4a3210"

func mustParseURL(t *testing.T, raw string) *url.URL {
	t.Helper()
	parsed, err := url.Parse(raw)
	if err != nil {
		t.Fatalf("parse url %q: %v", raw, err)
	}
	return parsed
}

func TestReturns503WhenAuthTokenUnconfigured(t *testing.T) {
	var upstreamHits atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		upstreamHits.Add(1)
		w.WriteHeader(http.StatusOK)
	}))
	defer upstream.Close()

	for _, token := range []string{"", "   \t\n "} {
		handler := newProxyHandler(proxyConfig{
			UpstreamURL: mustParseURL(t, upstream.URL),
			AuthToken:   token,
			AuthHeader:  defaultAuthHeader,
			Transport:   upstream.Client().Transport,
		})
		req := httptest.NewRequest(http.MethodGet, "https://proxy.example.run.app/v1/models", nil)
		req.Header.Set(defaultAuthHeader, "Bearer "+testAuthToken)
		rec := httptest.NewRecorder()

		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusServiceUnavailable {
			t.Fatalf("token %q: expected 503, got %d", token, rec.Code)
		}
		if got := rec.Header().Get("Cache-Control"); got != "no-store" {
			t.Fatalf("expected Cache-Control=no-store, got %q", got)
		}
		var payload map[string]string
		if err := json.Unmarshal(rec.Body.Bytes(), &payload); err != nil {
			t.Fatalf("decode JSON body: %v", err)
		}
		if payload["error"] != "proxy_not_configured" {
			t.Fatalf("expected error=proxy_not_configured, got %q", payload["error"])
		}
	}

	if upstreamHits.Load() != 0 {
		t.Fatalf("expected upstream never to be called, got %d hits", upstreamHits.Load())
	}
}

func TestRejectsMissingOrInvalidProxyAuthWith403(t *testing.T) {
	var upstreamHits atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		upstreamHits.Add(1)
		w.WriteHeader(http.StatusOK)
	}))
	defer upstream.Close()

	handler := newProxyHandler(proxyConfig{
		UpstreamURL: mustParseURL(t, upstream.URL),
		AuthToken:   testAuthToken,
		AuthHeader:  defaultAuthHeader,
		Transport:   upstream.Client().Transport,
	})

	cases := []struct {
		name   string
		values []string
	}{
		{name: "missing"},
		{name: "empty", values: []string{""}},
		{name: "raw token without Bearer", values: []string{testAuthToken}},
		{name: "basic scheme", values: []string{"Basic dXNlcjpwYXNz"}},
		{name: "bearer with empty token", values: []string{"Bearer "}},
		{name: "wrong token", values: []string{"Bearer " + testAuthToken + "-wrong"}},
		{name: "truncated token", values: []string{"Bearer " + testAuthToken[:len(testAuthToken)-1]}},
		{name: "trailing garbage", values: []string{"Bearer " + testAuthToken + " extra"}},
		{name: "duplicate headers", values: []string{"Bearer " + testAuthToken, "Bearer " + testAuthToken}},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, "https://proxy.example.run.app/v1/models", nil)
			for _, value := range tc.values {
				req.Header.Add(defaultAuthHeader, value)
			}
			rec := httptest.NewRecorder()

			handler.ServeHTTP(rec, req)

			if rec.Code != http.StatusForbidden {
				t.Fatalf("expected 403, got %d (body=%s)", rec.Code, rec.Body.String())
			}
			if got := rec.Header().Get("Cache-Control"); got != "no-store" {
				t.Fatalf("expected Cache-Control=no-store, got %q", got)
			}
			if got := rec.Header().Get("X-Content-Type-Options"); got != "nosniff" {
				t.Fatalf("expected X-Content-Type-Options=nosniff, got %q", got)
			}
			var payload map[string]string
			if err := json.Unmarshal(rec.Body.Bytes(), &payload); err != nil {
				t.Fatalf("decode JSON body: %v", err)
			}
			if payload["error"] != "forbidden" {
				t.Fatalf("expected error=forbidden, got %q", payload["error"])
			}
		})
	}

	if upstreamHits.Load() != 0 {
		t.Fatalf("expected upstream never to be called, got %d hits", upstreamHits.Load())
	}
}

func TestForwardsValidRequestAndStripsProxyAndClientOriginHeaders(t *testing.T) {
	var (
		gotMethod  string
		gotPath    string
		gotQuery   string
		gotHost    string
		gotBody    string
		gotHeaders http.Header
	)

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotMethod = r.Method
		gotPath = r.URL.Path
		gotQuery = r.URL.RawQuery
		gotHost = r.Host
		bodyBytes, _ := io.ReadAll(r.Body)
		gotBody = string(bodyBytes)
		gotHeaders = r.Header.Clone()

		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("X-Request-Id", "req_upstream_123")
		w.WriteHeader(http.StatusUnauthorized)
		_, _ = w.Write([]byte(`{"error":{"message":"Incorrect API key"}}`))
	}))
	defer upstream.Close()

	upstreamURL := mustParseURL(t, upstream.URL)
	proxyServer := httptest.NewServer(newProxyHandler(proxyConfig{
		UpstreamURL: upstreamURL,
		AuthToken:   testAuthToken,
		AuthHeader:  defaultAuthHeader,
		Transport:   upstream.Client().Transport,
	}))
	defer proxyServer.Close()

	reqBody := `{"model":"gpt-5.4","input":"hello"}`
	req, err := http.NewRequest(
		http.MethodPost,
		proxyServer.URL+"/v1/responses?stream=false&trace=1",
		strings.NewReader(reqBody),
	)
	if err != nil {
		t.Fatalf("create request: %v", err)
	}
	// Case-insensitive Bearer scheme should be accepted.
	req.Header.Set(defaultAuthHeader, "bearer "+testAuthToken)
	req.Header.Set("Authorization", "Bearer sk-openai-test-key")
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("OpenAI-Organization", "org-123")
	req.Header.Set("OpenAI-Project", "proj-456")

	// Client-origin and proxy headers that MUST be stripped.
	strippedHeaders := map[string]string{
		"X-Forwarded-For":          "203.0.113.42, 198.51.100.1",
		"X-Forwarded-Host":         "proxy.ddonts.com",
		"X-Forwarded-Proto":        "https",
		"X-Real-IP":                "203.0.113.42",
		"Forwarded":                "for=203.0.113.42;proto=https",
		"True-Client-IP":           "203.0.113.42",
		"CF-Connecting-IP":         "203.0.113.42",
		"CF-IPCountry":             "CN",
		"CF-Ray":                   "8abc1234-HKG",
		"CDN-Loop":                 "cloudflare",
		"Via":                      "1.1 google",
		"X-Cloud-Trace-Context":    "105445aa7843bc8bf206b12000100000/1;o=1",
		"Traceparent":              "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
		"X-Goog-IAP-JWT-Assertion": "eyJhbGciOiJFUzI1NiJ9",
		"Cookie":                   "session=secret",
	}
	for k, v := range strippedHeaders {
		req.Header.Set(k, v)
	}

	resp, err := proxyServer.Client().Do(req)
	if err != nil {
		t.Fatalf("do request: %v", err)
	}
	defer resp.Body.Close()

	respBody, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("read response: %v", err)
	}

	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 from upstream, got %d", resp.StatusCode)
	}
	if string(respBody) != `{"error":{"message":"Incorrect API key"}}` {
		t.Fatalf("unexpected response body: %s", respBody)
	}
	if resp.Header.Get("X-Request-Id") != "req_upstream_123" {
		t.Fatalf("expected X-Request-Id preserved, got %q", resp.Header.Get("X-Request-Id"))
	}

	if gotMethod != http.MethodPost {
		t.Fatalf("expected POST, got %s", gotMethod)
	}
	if gotPath != "/v1/responses" {
		t.Fatalf("expected path /v1/responses, got %q", gotPath)
	}
	if gotQuery != "stream=false&trace=1" {
		t.Fatalf("expected query preserved, got %q", gotQuery)
	}
	if gotHost != upstreamURL.Host {
		t.Fatalf("expected upstream Host %q, got %q", upstreamURL.Host, gotHost)
	}
	if gotBody != reqBody {
		t.Fatalf("expected body %q, got %q", reqBody, gotBody)
	}
	if gotHeaders.Get("Authorization") != "Bearer sk-openai-test-key" {
		t.Fatalf("expected upstream Authorization preserved, got %q", gotHeaders.Get("Authorization"))
	}
	if gotHeaders.Get("OpenAI-Organization") != "org-123" {
		t.Fatalf("expected OpenAI-Organization preserved, got %q", gotHeaders.Get("OpenAI-Organization"))
	}
	if gotHeaders.Get("OpenAI-Project") != "proj-456" {
		t.Fatalf("expected OpenAI-Project preserved, got %q", gotHeaders.Get("OpenAI-Project"))
	}
	if gotHeaders.Get(defaultAuthHeader) != "" {
		t.Fatalf("expected %s to be stripped, got %q", defaultAuthHeader, gotHeaders.Get(defaultAuthHeader))
	}
	for k := range strippedHeaders {
		if val := gotHeaders.Get(k); val != "" {
			t.Fatalf("expected header %q to be stripped, got %q", k, val)
		}
	}
}

func TestStreamsSSEWithoutBuffering(t *testing.T) {
	releaseSecondChunk := make(chan struct{})
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		flusher, ok := w.(http.Flusher)
		if !ok {
			t.Error("upstream ResponseWriter does not implement http.Flusher")
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-cache")
		w.WriteHeader(http.StatusOK)

		_, _ = io.WriteString(w, "data: {\"delta\":\"chunk-1\"}\n\n")
		flusher.Flush()

		select {
		case <-releaseSecondChunk:
		case <-r.Context().Done():
			return
		case <-time.After(5 * time.Second):
			return
		}

		_, _ = io.WriteString(w, "data: {\"delta\":\"chunk-2\"}\n\n")
		flusher.Flush()
	}))
	defer upstream.Close()

	proxyServer := httptest.NewServer(newProxyHandler(proxyConfig{
		UpstreamURL: mustParseURL(t, upstream.URL),
		AuthToken:   testAuthToken,
		AuthHeader:  defaultAuthHeader,
		Transport:   upstream.Client().Transport,
	}))
	defer proxyServer.Close()

	req, err := http.NewRequest(http.MethodPost, proxyServer.URL+"/v1/responses", strings.NewReader(`{"stream":true}`))
	if err != nil {
		t.Fatalf("create request: %v", err)
	}
	req.Header.Set(defaultAuthHeader, "Bearer "+testAuthToken)

	resp, err := proxyServer.Client().Do(req)
	if err != nil {
		t.Fatalf("do request: %v", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200, got %d", resp.StatusCode)
	}
	if got := resp.Header.Get("X-Accel-Buffering"); got != "no" {
		t.Fatalf("expected X-Accel-Buffering=no on SSE response, got %q", got)
	}

	reader := bufio.NewReader(resp.Body)
	firstLineCh := make(chan string, 1)
	go func() {
		line, _ := reader.ReadString('\n')
		firstLineCh <- line
	}()

	select {
	case line := <-firstLineCh:
		if line != "data: {\"delta\":\"chunk-1\"}\n" {
			t.Fatalf("unexpected first SSE line: %q", line)
		}
	case <-time.After(2 * time.Second):
		close(releaseSecondChunk)
		t.Fatal("timed out waiting for first SSE chunk; response appears to be buffered")
	}

	// Read empty delimiter line, then release chunk-2.
	if _, err := reader.ReadString('\n'); err != nil {
		t.Fatalf("read separator line: %v", err)
	}
	close(releaseSecondChunk)

	secondLine, err := reader.ReadString('\n')
	if err != nil {
		t.Fatalf("read second chunk: %v", err)
	}
	if secondLine != "data: {\"delta\":\"chunk-2\"}\n" {
		t.Fatalf("unexpected second SSE line: %q", secondLine)
	}
}

func TestDoesNotAutoFollowRedirects(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Location", "https://evil.example.com/steal")
		w.WriteHeader(http.StatusFound)
	}))
	defer upstream.Close()

	proxyServer := httptest.NewServer(newProxyHandler(proxyConfig{
		UpstreamURL: mustParseURL(t, upstream.URL),
		AuthToken:   testAuthToken,
		AuthHeader:  defaultAuthHeader,
		Transport:   upstream.Client().Transport,
	}))
	defer proxyServer.Close()

	client := &http.Client{
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	req, err := http.NewRequest(http.MethodGet, proxyServer.URL+"/v1/models", nil)
	if err != nil {
		t.Fatalf("create request: %v", err)
	}
	req.Header.Set(defaultAuthHeader, "Bearer "+testAuthToken)
	req.Header.Set("Authorization", "Bearer sk-never-leak")

	resp, err := client.Do(req)
	if err != nil {
		t.Fatalf("do request: %v", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusFound {
		t.Fatalf("expected 302 passthrough, got %d", resp.StatusCode)
	}
	if got := resp.Header.Get("Location"); got != "https://evil.example.com/steal" {
		t.Fatalf("expected Location passthrough, got %q", got)
	}
}

type failingRoundTripper struct {
	err error
}

func (f failingRoundTripper) RoundTrip(*http.Request) (*http.Response, error) {
	return nil, f.err
}

func TestReturns502OnUpstreamFailure(t *testing.T) {
	handler := newProxyHandler(proxyConfig{
		UpstreamURL: mustParseURL(t, "https://api.openai.com"),
		AuthToken:   testAuthToken,
		AuthHeader:  defaultAuthHeader,
		Transport:   failingRoundTripper{err: errors.New("dial tcp: connection refused")},
	})

	req := httptest.NewRequest(http.MethodGet, "https://proxy.example.run.app/v1/models", nil)
	req.Header.Set(defaultAuthHeader, "Bearer "+testAuthToken)
	rec := httptest.NewRecorder()

	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadGateway {
		t.Fatalf("expected 502, got %d", rec.Code)
	}
	if got := rec.Header().Get("Cache-Control"); got != "no-store" {
		t.Fatalf("expected Cache-Control=no-store, got %q", got)
	}
	var payload map[string]string
	if err := json.Unmarshal(rec.Body.Bytes(), &payload); err != nil {
		t.Fatalf("decode JSON body: %v", err)
	}
	if payload["error"] != "upstream_error" {
		t.Fatalf("expected error=upstream_error, got %q", payload["error"])
	}
}
