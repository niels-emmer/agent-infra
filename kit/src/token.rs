//! Bearer token loading, validation and constant-time comparison.

use anyhow::{bail, Context, Result};
use subtle::ConstantTimeEq;

/// Minimum accepted token length (characters).
pub const MIN_TOKEN_LEN: usize = 16;

/// Load the bearer token.
///
/// `MCP_TOKEN_FILE` wins over `MCP_TOKEN` when both are set. The service must refuse
/// to start (fail closed) when no usable token is configured.
pub fn load_token() -> Result<String> {
    if let Some(path) = env_nonempty("MCP_TOKEN_FILE") {
        let raw = std::fs::read_to_string(&path)
            .with_context(|| format!("reading MCP_TOKEN_FILE: {path}"))?;
        return validate_token(raw.trim(), "MCP_TOKEN_FILE");
    }
    if let Some(token) = env_nonempty("MCP_TOKEN") {
        return validate_token(&token, "MCP_TOKEN");
    }
    bail!("no token configured: set MCP_TOKEN_FILE or MCP_TOKEN (>= {MIN_TOKEN_LEN} characters)")
}

fn env_nonempty(key: &str) -> Option<String> {
    std::env::var(key)
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

/// Validate a candidate token: at least [`MIN_TOKEN_LEN`] chars, no whitespace.
pub fn validate_token(token: &str, source: &str) -> Result<String> {
    if token.len() < MIN_TOKEN_LEN {
        bail!("{source} is shorter than {MIN_TOKEN_LEN} characters");
    }
    if token.chars().any(char::is_whitespace) {
        bail!("{source} must not contain whitespace");
    }
    Ok(token.to_string())
}

/// Extract the bearer token from an `Authorization` header, if present and well-formed.
pub fn bearer_from_headers(headers: &http::HeaderMap) -> Option<String> {
    headers
        .get(http::header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

/// Constant-time token comparison.
pub fn token_matches(presented: &str, expected: &str) -> bool {
    let a = presented.as_bytes();
    let b = expected.as_bytes();
    a.len() == b.len() && bool::from(a.ct_eq(b))
}

/// True when the request carries the expected bearer token.
pub fn authorized(headers: &http::HeaderMap, expected: &str) -> bool {
    bearer_from_headers(headers)
        .map(|t| token_matches(&t, expected))
        .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::{HeaderMap, HeaderValue};

    #[test]
    fn compares_tokens_in_constant_time() {
        assert!(token_matches("abcdefghijklmnop", "abcdefghijklmnop"));
        assert!(!token_matches("abcdefghijklmnop", "abcdefghijklmnoq"));
        assert!(!token_matches("short", "muchlongertokenvalue"));
    }

    #[test]
    fn validates_token_length_and_whitespace() {
        assert!(validate_token("abcdefghijklmnop", "test").is_ok());
        assert!(validate_token("too-short", "test").is_err());
        assert!(validate_token("has whitespace inside", "test").is_err());
    }

    #[test]
    fn extracts_bearer_token() {
        let mut headers = HeaderMap::new();
        headers.insert(
            http::header::AUTHORIZATION,
            HeaderValue::from_static("Bearer abcdefghijklmnop"),
        );
        assert_eq!(
            bearer_from_headers(&headers).as_deref(),
            Some("abcdefghijklmnop")
        );
        assert!(authorized(&headers, "abcdefghijklmnop"));
        assert!(!authorized(&headers, "different-token-value"));
        assert_eq!(bearer_from_headers(&HeaderMap::new()), None);
    }
}
