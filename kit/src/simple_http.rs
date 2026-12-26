//! Minimal blocking plain-HTTP JSON client (LAN services are HTTP-only) used by the
//! services' CLI subcommands. No external dependencies.

use anyhow::{anyhow, bail, Result};
use serde_json::Value;
use std::io::{Read, Write};
use std::net::TcpStream;
use std::time::Duration;

/// Result of a simple HTTP request.
#[derive(Debug, Clone)]
pub struct Response {
    pub status: u16,
    pub body: Value,
    pub text: String,
}

/// Send an HTTP request to `http://host:port/path` (no TLS) and parse the JSON body.
///
/// Returns `Ok(Response)` for any completed HTTP exchange (including 4xx/5xx) so the
/// caller can inspect `status`; `Err` is a transport/parse failure.
pub fn request(
    method: &str,
    url: &str,
    token: Option<&str>,
    body: Option<&Value>,
) -> Result<Response> {
    let rest = url
        .strip_prefix("http://")
        .ok_or_else(|| anyhow!("only plain http:// URLs are supported: {url}"))?;
    let (authority, target) = match rest.find('/') {
        Some(idx) => (&rest[..idx], &rest[idx..]),
        None => (rest, "/"),
    };
    let (host, port) = match authority.rfind(':') {
        Some(idx) => (
            &authority[..idx],
            authority[idx + 1..]
                .parse::<u16>()
                .map_err(|_| anyhow!("invalid port in {url}"))?,
        ),
        None => (authority, 80u16),
    };

    let payload = body.map(|b| b.to_string()).unwrap_or_default();
    let mut stream =
        TcpStream::connect((host, port)).map_err(|e| anyhow!("connect {host}:{port}: {e}"))?;
    let _ = stream.set_read_timeout(Some(Duration::from_secs(15)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(15)));

    let mut req = String::new();
    req.push_str(&format!("{method} {target} HTTP/1.1\r\n"));
    req.push_str(&format!("Host: {host}:{port}\r\n"));
    req.push_str("Accept: application/json\r\n");
    req.push_str("Connection: close\r\n");
    if let Some(token) = token {
        req.push_str(&format!("Authorization: Bearer {token}\r\n"));
    }
    if body.is_some() {
        req.push_str("Content-Type: application/json\r\n");
        req.push_str(&format!("Content-Length: {}\r\n", payload.len()));
    }
    req.push_str("\r\n");
    req.push_str(&payload);

    stream.write_all(req.as_bytes())?;
    let mut raw = Vec::new();
    stream.read_to_end(&mut raw)?;
    let text = String::from_utf8_lossy(&raw).to_string();

    let (head, body_text) = match text.split_once("\r\n\r\n") {
        Some((h, b)) => (h, b),
        None => bail!("malformed HTTP response (no header/body separator)"),
    };
    let status = head
        .lines()
        .next()
        .and_then(|l| l.split_whitespace().nth(1))
        .and_then(|s| s.parse::<u16>().ok())
        .ok_or_else(|| anyhow!("malformed HTTP status line"))?;
    // Handle chunked bodies (our servers send Content-Length; this is a safety net).
    let body_text = dechunk(body_text);
    let json =
        serde_json::from_str(&body_text).unwrap_or_else(|_| Value::String(body_text.clone()));
    Ok(Response {
        status,
        body: json,
        text: body_text,
    })
}

fn dechunk(text: &str) -> String {
    // If the body looks chunked (each line "hex\r\n<chunk>"), decode; otherwise return as-is.
    let mut out = String::new();
    let mut rest = text;
    let mut decoded = false;
    while let Some((size_line, after)) = rest.split_once("\r\n") {
        let trimmed = size_line.trim();
        let Ok(size) = usize::from_str_radix(trimmed, 16) else {
            return text.to_string();
        };
        decoded = true;
        if size == 0 {
            break;
        }
        if after.len() < size {
            return text.to_string();
        }
        out.push_str(&after[..size]);
        rest = after[size..].strip_prefix("\r\n").unwrap_or(&after[size..]);
    }
    if decoded {
        out
    } else {
        text.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_https() {
        assert!(request("GET", "https://example.com/", None, None).is_err());
    }
}
