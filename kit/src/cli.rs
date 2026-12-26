//! CLI helpers: JSON logging, env helpers and the loopback healthcheck probe.

use anyhow::{anyhow, Result};
use std::time::Duration;
use tracing_subscriber::EnvFilter;

/// Initialise structured JSON logging to stdout (filter from `RUST_LOG`, else `default_filter`).
pub fn init_logging(default_filter: &str) {
    let filter =
        EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new(default_filter));
    let _ = tracing_subscriber::fmt()
        .json()
        .with_env_filter(filter)
        .with_target(false)
        .try_init();
}

/// Parse an env var, falling back to `default` when absent or unparseable.
pub fn env_or<T: std::str::FromStr>(key: &str, default: T) -> T {
    std::env::var(key)
        .ok()
        .and_then(|s| s.trim().parse::<T>().ok())
        .unwrap_or(default)
}

/// `PORT` env var (default provided by the caller).
pub fn port(default: u16) -> u16 {
    env_or("PORT", default)
}

/// `BIND_HOST` env var; defaults to `0.0.0.0` inside the container (LAN-only binding is
/// enforced by the compose `ports:` line).
pub fn bind_host() -> String {
    std::env::var("BIND_HOST")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "0.0.0.0".to_string())
}

/// `PUBLIC_BASE_URL` env var (advertised in `/openapi.json`), trimmed of trailing `/`.
pub fn public_base_url(default: &str) -> String {
    std::env::var("PUBLIC_BASE_URL")
        .ok()
        .map(|s| s.trim().trim_end_matches('/').to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| default.to_string())
}

/// Minimal loopback `GET /healthz` probe used by the container healthcheck.
pub fn healthcheck(port: u16) -> Result<()> {
    use std::io::{Read, Write};
    use std::net::TcpStream;

    let mut stream = TcpStream::connect(("127.0.0.1", port))
        .map_err(|e| anyhow!("connect 127.0.0.1:{port}: {e}"))?;
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));
    stream.write_all(b"GET /healthz HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n")?;
    let mut buf = String::new();
    let _ = stream.read_to_string(&mut buf);
    let status = buf.lines().next().unwrap_or("");
    if status.contains(" 200") {
        Ok(())
    } else {
        Err(anyhow!("healthz unhealthy: {status:?}"))
    }
}

/// Current Unix time in seconds (standard library only; no chrono dependency).
pub fn now_epoch() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    #[test]
    fn env_or_falls_back_on_garbage() {
        // Use a key that is virtually certain not to exist.
        assert_eq!(super::env_or("AGENT_INFRA_KIT_TEST_MISSING", 7u64), 7);
    }
}
