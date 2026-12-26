//! HTTP helpers shared by every service: health JSON, security headers, 401,
//! rmcp Streamable-HTTP config and graceful shutdown.

use axum::http::header::{self, HeaderValue};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Json, Response};
use serde_json::{json, Value};
use std::time::Duration;

/// `GET /healthz` body: `{"status":"ok","version":"…","uptime_s":N}`.
pub fn health_json(version: &str, uptime: Duration) -> Value {
    json!({
        "status": "ok",
        "version": version,
        "uptime_s": uptime.as_secs()
    })
}

/// Standard 401 response used by every bearer-gated handler.
pub fn unauthorized() -> Response {
    (
        StatusCode::UNAUTHORIZED,
        Json(json!({
            "error": "unauthorized",
            "message": "a valid Authorization: Bearer token is required"
        })),
    )
        .into_response()
}

/// True when the request carries the expected bearer token.
pub fn authorized(headers: &HeaderMap, expected: &str) -> bool {
    crate::token::authorized(headers, expected)
}

/// Baseline security headers for every response.
pub async fn security_headers(
    req: axum::extract::Request,
    next: axum::middleware::Next,
) -> Response {
    let mut resp = next.run(req).await;
    let headers = resp.headers_mut();
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    resp
}

/// rmcp Streamable-HTTP server config matching the suite's stateless JSON setup.
///
/// When `allowed_hosts` is empty, rmcp's loopback-only Host check is disabled (the
/// services are reached via `192.168.101.252:<port>`).
pub fn streamable_config(
    allowed_hosts: &[String],
) -> rmcp::transport::streamable_http_server::StreamableHttpServerConfig {
    let cfg = rmcp::transport::streamable_http_server::StreamableHttpServerConfig::default()
        .with_json_response(true)
        .with_legacy_session_mode(false);
    if allowed_hosts.is_empty() {
        cfg.disable_allowed_hosts()
    } else {
        cfg.with_allowed_hosts(allowed_hosts.to_vec())
    }
}

/// Resolve on Ctrl-C or (on Unix) SIGTERM, so `docker stop` triggers a graceful shutdown.
pub async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };

    #[cfg(unix)]
    let terminate = async {
        match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            Ok(mut sig) => {
                sig.recv().await;
            }
            Err(_) => std::future::pending::<()>().await,
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {}
        _ = terminate => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn health_json_shape() {
        let v = health_json("1.2.3", Duration::from_secs(42));
        assert_eq!(v["status"], "ok");
        assert_eq!(v["version"], "1.2.3");
        assert_eq!(v["uptime_s"], 42);
    }
}
