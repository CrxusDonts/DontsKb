package main

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"log"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"
)

const (
	defaultUpstreamURL = "https://api.openai.com"
	defaultAuthHeader  = "X-Proxy-Authorization"
	defaultPort        = "8080"
)

var strippedExactHeaders = map[string]struct{}{
	"forwarded":                {},
	"x-real-ip":                {},
	"true-client-ip":           {},
	"client-ip":                {},
	"x-client-ip":              {},
	"fastly-client-ip":         {},
	"x-cluster-client-ip":      {},
	"x-original-forwarded-for": {},
	"cdn-loop":                 {},
	"via":                      {},
	"cookie":                   {},
	"x-cloud-trace-context":    {},
	"traceparent":              {},
	"tracestate":               {},
	"grpc-trace-bin":           {},
}

var strippedHeaderPrefixes = []string{
	"x-forwarded-",
	"cf-",
	"x-goog-",
	"x-appengine-",
	"x-amzn-",
	"x-vercel-",
	"fly-",
}

type proxyConfig struct {
	UpstreamURL *url.URL
	AuthToken   string
	AuthHeader  string
	Transport   http.RoundTripper
}

func newUpstreamTransport() *http.Transport {
	return &http.Transport{
		Proxy: nil,
		DialContext: (&net.Dialer{
			Timeout:   30 * time.Second,
			KeepAlive: 30 * time.Second,
		}).DialContext,
		ForceAttemptHTTP2:     true,
		MaxIdleConns:          100,
		MaxIdleConnsPerHost:   100,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   30 * time.Second,
		ExpectContinueTimeout: 5 * time.Second,
		// Zero allows arbitrarily long reasoning before first response header/SSE chunk;
		// request lifetime is governed by Cloud Run's request timeout and client context.
		ResponseHeaderTimeout: 0,
		// Avoid silent gzip injection or transparent re-buffering on streaming responses.
		DisableCompression: true,
	}
}

func writeJSONError(w http.ResponseWriter, status int, code, message string) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]string{
		"error":   code,
		"message": message,
	})
}

func extractBearerToken(rawHeader string) (string, bool) {
	trimmed := strings.TrimSpace(rawHeader)
	if len(trimmed) < 7 || !strings.EqualFold(trimmed[:6], "bearer") {
		return "", false
	}
	if trimmed[6] != ' ' && trimmed[6] != '\t' {
		return "", false
	}
	token := strings.TrimLeft(trimmed[6:], " \t")
	if token == "" {
		return "", false
	}
	for i := 0; i < len(token); i++ {
		c := token[i]
		if c <= 0x20 || c == 0x7f {
			return "", false
		}
	}
	return token, true
}

func constantTimeTokenMatch(provided, expected string) bool {
	providedSum := sha256.Sum256([]byte(provided))
	expectedSum := sha256.Sum256([]byte(expected))
	return subtle.ConstantTimeCompare(providedSum[:], expectedSum[:]) == 1
}

func shouldStripHeader(headerName, authHeaderLower string) bool {
	lower := strings.ToLower(headerName)
	if lower == authHeaderLower {
		return true
	}
	if _, ok := strippedExactHeaders[lower]; ok {
		return true
	}
	for _, prefix := range strippedHeaderPrefixes {
		if strings.HasPrefix(lower, prefix) {
			return true
		}
	}
	return false
}

func newProxyHandler(cfg proxyConfig) http.Handler {
	authHeader := strings.TrimSpace(cfg.AuthHeader)
	if authHeader == "" {
		authHeader = defaultAuthHeader
	}
	authHeaderLower := strings.ToLower(authHeader)
	expectedToken := strings.TrimSpace(cfg.AuthToken)

	transport := cfg.Transport
	if transport == nil {
		transport = newUpstreamTransport()
	}

	reverseProxy := &httputil.ReverseProxy{
		Rewrite: func(pr *httputil.ProxyRequest) {
			// SetURL updates scheme/host/path/query and clears Out.Host so the upstream
			// receives the target Host header. Do NOT call SetXForwarded() so client IPs
			// are never forwarded.
			pr.SetURL(cfg.UpstreamURL)
			for name := range pr.Out.Header {
				if shouldStripHeader(name, authHeaderLower) {
					delete(pr.Out.Header, name)
				}
			}
		},
		Transport:     transport,
		FlushInterval: -1,
		ModifyResponse: func(resp *http.Response) error {
			contentType := strings.ToLower(strings.TrimSpace(resp.Header.Get("Content-Type")))
			if strings.HasPrefix(contentType, "text/event-stream") {
				resp.Header.Set("X-Accel-Buffering", "no")
				resp.Header.Set("Cache-Control", "no-cache, no-store")
			}
			return nil
		},
		ErrorHandler: func(w http.ResponseWriter, r *http.Request, err error) {
			if errors.Is(err, context.Canceled) {
				return
			}
			log.Printf("upstream proxy error method=%s path=%s err=%v", r.Method, r.URL.Path, err)
			writeJSONError(w, http.StatusBadGateway, "upstream_error", "Failed to reach upstream.")
		},
	}

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if expectedToken == "" {
			writeJSONError(w, http.StatusServiceUnavailable, "proxy_not_configured", "Proxy authentication token is not configured.")
			return
		}

		authValues := r.Header.Values(authHeader)
		if len(authValues) != 1 {
			writeJSONError(w, http.StatusForbidden, "forbidden", "Valid proxy authorization is required.")
			return
		}
		providedToken, ok := extractBearerToken(authValues[0])
		if !ok || !constantTimeTokenMatch(providedToken, expectedToken) {
			writeJSONError(w, http.StatusForbidden, "forbidden", "Valid proxy authorization is required.")
			return
		}

		reverseProxy.ServeHTTP(w, r)
	})
}

func envOrDefault(key, fallback string) string {
	if value := strings.TrimSpace(os.Getenv(key)); value != "" {
		return value
	}
	return fallback
}

func main() {
	rawUpstream := envOrDefault("UPSTREAM_BASE_URL", defaultUpstreamURL)
	upstreamURL, err := url.Parse(rawUpstream)
	if err != nil || upstreamURL.Host == "" || (upstreamURL.Scheme != "https" && upstreamURL.Scheme != "http") {
		log.Fatalf("invalid UPSTREAM_BASE_URL: %q", rawUpstream)
	}

	port := envOrDefault("PORT", defaultPort)
	authHeader := envOrDefault("PROXY_AUTH_HEADER", defaultAuthHeader)
	authToken := strings.TrimSpace(os.Getenv("PROXY_AUTH_TOKEN"))

	server := &http.Server{
		Addr: ":" + port,
		Handler: newProxyHandler(proxyConfig{
			UpstreamURL: upstreamURL,
			AuthToken:   authToken,
			AuthHeader:  authHeader,
		}),
		ReadHeaderTimeout: 30 * time.Second,
		ReadTimeout:       0,
		WriteTimeout:      0,
		IdleTimeout:       120 * time.Second,
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	errCh := make(chan error, 1)
	go func() {
		log.Printf("openai reverse proxy listening on :%s upstream=%s authHeader=%s configured=%t",
			port, upstreamURL.Host, authHeader, authToken != "")
		if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
		close(errCh)
	}()

	select {
	case err := <-errCh:
		if err != nil {
			log.Fatalf("server failed: %v", err)
		}
	case <-ctx.Done():
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := server.Shutdown(shutdownCtx); err != nil {
			log.Printf("graceful shutdown error: %v", err)
		}
	}
}
