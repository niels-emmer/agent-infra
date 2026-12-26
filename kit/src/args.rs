//! Helpers for reading MCP tool arguments out of a `serde_json::Map`.

use serde_json::{Map, Value};

pub type Args = Map<String, Value>;

/// Required string argument.
pub fn require_str(args: &Args, key: &str) -> Result<String, String> {
    match args.get(key) {
        Some(Value::String(s)) => Ok(s.clone()),
        None => Err(format!("missing required argument: {key}")),
        Some(_) => Err(format!("{key} must be a string")),
    }
}

/// Optional string argument (absent or null → `None`).
pub fn opt_str(args: &Args, key: &str) -> Result<Option<String>, String> {
    match args.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(s)) => Ok(Some(s.clone())),
        Some(_) => Err(format!("{key} must be a string")),
    }
}

/// Required non-negative integer argument.
pub fn require_u64(args: &Args, key: &str) -> Result<u64, String> {
    match args.get(key) {
        Some(v) => to_u64(v, key),
        None => Err(format!("missing required argument: {key}")),
    }
}

/// Optional non-negative integer argument.
pub fn opt_u64(args: &Args, key: &str) -> Result<Option<u64>, String> {
    match args.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(v) => Ok(Some(to_u64(v, key)?)),
    }
}

fn to_u64(v: &Value, key: &str) -> Result<u64, String> {
    match v {
        Value::Number(n) => n
            .as_u64()
            .ok_or_else(|| format!("{key} must be a non-negative integer")),
        Value::String(s) => s
            .trim()
            .parse::<u64>()
            .map_err(|_| format!("{key} must be a non-negative integer")),
        _ => Err(format!("{key} must be a non-negative integer")),
    }
}

/// Optional boolean argument.
pub fn opt_bool(args: &Args, key: &str) -> Result<Option<bool>, String> {
    match args.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Bool(b)) => Ok(Some(*b)),
        Some(_) => Err(format!("{key} must be a boolean")),
    }
}

/// Optional array-of-strings argument.
pub fn opt_string_list(args: &Args, key: &str) -> Result<Option<Vec<String>>, String> {
    match args.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Array(items)) => {
            let mut out = Vec::with_capacity(items.len());
            for item in items {
                match item {
                    Value::String(s) => out.push(s.clone()),
                    _ => return Err(format!("{key} must be an array of strings")),
                }
            }
            Ok(Some(out))
        }
        Some(_) => Err(format!("{key} must be an array of strings")),
    }
}

/// Turn any JSON value into a compact human-readable string (used in error messages).
pub fn describe_key(args: &Args, key: &str) -> String {
    match args.get(key) {
        None => "absent".to_string(),
        Some(v) => v.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn map(v: Value) -> Args {
        v.as_object().cloned().unwrap_or_default()
    }

    #[test]
    fn parses_strings_and_numbers() {
        let a = map(json!({"s": "hi", "n": 5, "arr": ["a", "b"], "b": true}));
        assert_eq!(require_str(&a, "s").unwrap(), "hi");
        assert_eq!(opt_u64(&a, "n").unwrap(), Some(5));
        assert_eq!(
            opt_string_list(&a, "arr").unwrap(),
            Some(vec!["a".into(), "b".into()])
        );
        assert_eq!(opt_bool(&a, "b").unwrap(), Some(true));
        assert!(opt_str(&a, "n").is_err());
        assert!(require_u64(&a, "missing").is_err());
    }
}
