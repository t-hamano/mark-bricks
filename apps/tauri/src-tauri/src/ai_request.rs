//! Sends the AI assistant's requests to the provider's API with the API key,
//! and streams the response back to the webview. The key stays here: the
//! webview sends the request body and gets the response, but never the key.
//!
//! Each provider has fixed endpoints, so the command cannot be used to send
//! the key anywhere else. The Gemini API names the model in the URL, so only
//! a model id is accepted there.

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use futures_util::StreamExt;
use serde::Serialize;
use tauri::ipc::Channel;
use tauri::{State, WebviewWindow};
use tokio::sync::oneshot;

use crate::api_key::{self, OsKeyStore, Provider};

const ANTHROPIC_MESSAGES_URL: &str = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_MODELS_URL: &str = "https://api.anthropic.com/v1/models";
const OPENAI_RESPONSES_URL: &str = "https://api.openai.com/v1/responses";
const OPENAI_MODELS_URL: &str = "https://api.openai.com/v1/models";
const GEMINI_MODELS_URL: &str = "https://generativelanguage.googleapis.com/v1beta/models";

/// The API version the adapter's requests are written for.
const ANTHROPIC_VERSION: &str = "2026-10-21";

/// The beta features the adapter's requests use: `fallbacks: "default"`.
const ANTHROPIC_BETAS: &str = "server-side-fallback-2026-07-01";

/// The requests in progress, by the id the webview gave them, so that they
/// can be cancelled.
#[derive(Default)]
pub struct AiRequests(Mutex<HashMap<String, oneshot::Sender<()>>>);

/// What the webview receives while the response streams in.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "event", content = "data", rename_all = "camelCase")]
pub enum AiStreamEvent {
    /// The next piece of the response body.
    Chunk(String),
    /// The response body ended. Sent last, so the webview knows it has
    /// every chunk.
    End,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(tag = "code", rename_all = "snake_case")]
pub enum AiRequestError {
    /// No API key is saved for the provider.
    NoApiKey,
    /// The API answered with an error status. `body` is its response body.
    Http {
        status: u16,
        body: String,
    },
    /// The API could not be reached, or the connection broke.
    Network {
        message: String,
    },
    Cancelled,
    Other {
        message: String,
    },
}

impl AiRequestError {
    fn other(error: impl ToString) -> Self {
        Self::Other {
            message: error.to_string(),
        }
    }

    fn network(error: reqwest::Error) -> Self {
        Self::Network {
            message: error.to_string(),
        }
    }
}

/// The API endpoints the commands send requests to.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Endpoint<'a> {
    /// Sends a message and streams the answer. The Gemini API names the
    /// model in the URL, and the other APIs in the body, where `model` is
    /// not used.
    Messages { model: &'a str },
    /// Lists the models.
    Models,
}

/// The URL and headers of a request to the provider's API.
fn request_parts(
    provider: Provider,
    endpoint: Endpoint,
    api_key: &str,
) -> (String, Vec<(&'static str, String)>) {
    match provider {
        Provider::Anthropic => {
            let mut headers = vec![
                ("x-api-key", api_key.to_string()),
                ("anthropic-version", ANTHROPIC_VERSION.to_string()),
                ("anthropic-beta", ANTHROPIC_BETAS.to_string()),
            ];
            let url = match endpoint {
                Endpoint::Messages { .. } => {
                    headers.push(("content-type", "application/json".to_string()));
                    ANTHROPIC_MESSAGES_URL
                }
                Endpoint::Models => ANTHROPIC_MODELS_URL,
            };
            (url.to_string(), headers)
        }
        Provider::OpenAi => {
            let mut headers = vec![("authorization", format!("Bearer {api_key}"))];
            let url = match endpoint {
                Endpoint::Messages { .. } => {
                    headers.push(("content-type", "application/json".to_string()));
                    OPENAI_RESPONSES_URL
                }
                Endpoint::Models => OPENAI_MODELS_URL,
            };
            (url.to_string(), headers)
        }
        Provider::Google => {
            let mut headers = vec![("x-goog-api-key", api_key.to_string())];
            let url = match endpoint {
                Endpoint::Messages { model } => {
                    headers.push(("content-type", "application/json".to_string()));
                    format!("{GEMINI_MODELS_URL}/{model}:streamGenerateContent?alt=sse")
                }
                Endpoint::Models => GEMINI_MODELS_URL.to_string(),
            };
            (url, headers)
        }
    }
}

/// Whether `model` can be put in the path of a Gemini API URL: a model id,
/// such as `gemini-3.6-flash`, and nothing that changes the path.
fn is_model_id(model: &str) -> bool {
    !model.is_empty()
        && !model.starts_with('.')
        && model
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '.' | '_'))
}

/// Splits the model from a request's body, for the APIs that name it in the
/// URL. The webview sends it in the body's `model`, which the Gemini API
/// does not accept, so it is taken out.
///
/// Returns the model, or an empty string for the other APIs, and the body
/// to send.
fn split_model(provider: Provider, body: String) -> Result<(String, String), AiRequestError> {
    if provider != Provider::Google {
        return Ok((String::new(), body));
    }
    let mut value: serde_json::Value =
        serde_json::from_str(&body).map_err(AiRequestError::other)?;
    let model = value
        .as_object_mut()
        .and_then(|object| object.remove("model"))
        .and_then(|model| model.as_str().map(str::to_string))
        .filter(|model| is_model_id(model))
        .ok_or_else(|| AiRequestError::other("The request names no valid model."))?;
    Ok((model, value.to_string()))
}

/// Reads the saved key, off the main thread.
async fn read_api_key(provider: Provider) -> Result<String, AiRequestError> {
    api_key::run_blocking(move || api_key::read_key(&OsKeyStore, provider))
        .await
        .map_err(AiRequestError::other)?
        .ok_or(AiRequestError::NoApiKey)
}

fn client() -> Result<&'static reqwest::Client, AiRequestError> {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    if let Some(client) = CLIENT.get() {
        return Ok(client);
    }
    // reqwest is built without a TLS crypto provider, as for the updater.
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        // rustls 0.23.48 deprecates the ring provider in favor of aws-lc-rs,
        // which adds post-quantum key exchange. Moving to aws-lc-rs changes
        // the build, so it is left for a separate change.
        #[allow(deprecated)]
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    let client = reqwest::Client::builder()
        // The key is sent in headers, such as `x-api-key`, that reqwest
        // keeps when a redirect leads to another host. The APIs do not
        // redirect, so a redirect is answered as an error instead.
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(30))
        // The API sends pings while the model thinks, so a long silence
        // means the connection is gone.
        .read_timeout(Duration::from_secs(300))
        .build()
        .map_err(AiRequestError::other)?;
    Ok(CLIENT.get_or_init(|| client))
}

/// Decodes a byte stream as UTF-8 when a character can be cut between
/// chunks.
#[derive(Default)]
struct Utf8Decoder {
    pending: Vec<u8>,
}

impl Utf8Decoder {
    /// Returns the text the bytes complete. An incomplete character at the
    /// end waits for the next chunk, and invalid bytes become U+FFFD.
    fn push(&mut self, bytes: &[u8]) -> String {
        self.pending.extend_from_slice(bytes);
        let mut text = String::new();
        loop {
            match std::str::from_utf8(&self.pending) {
                Ok(valid) => {
                    text.push_str(valid);
                    self.pending.clear();
                    return text;
                }
                Err(error) => {
                    let valid_up_to = error.valid_up_to();
                    text.push_str(
                        std::str::from_utf8(&self.pending[..valid_up_to])
                            .expect("the prefix is valid UTF-8"),
                    );
                    match error.error_len() {
                        // The rest may be completed by the next chunk.
                        None => {
                            self.pending.drain(..valid_up_to);
                            return text;
                        }
                        Some(len) => {
                            text.push(char::REPLACEMENT_CHARACTER);
                            self.pending.drain(..valid_up_to + len);
                        }
                    }
                }
            }
        }
    }

    /// Returns what is left when the stream ends.
    fn finish(&mut self) -> String {
        let text = String::from_utf8_lossy(&self.pending).into_owned();
        self.pending.clear();
        text
    }
}

async fn send(
    provider: Provider,
    api_key: String,
    body: String,
    on_event: &Channel<AiStreamEvent>,
) -> Result<(), AiRequestError> {
    let (model, body) = split_model(provider, body)?;
    let (url, headers) = request_parts(provider, Endpoint::Messages { model: &model }, &api_key);
    let mut request = client()?.post(url).body(body);
    for (name, value) in headers {
        request = request.header(name, value);
    }
    let response = request.send().await.map_err(AiRequestError::network)?;

    let status = response.status();
    if !status.is_success() {
        let body = response.text().await.unwrap_or_default();
        return Err(AiRequestError::Http {
            status: status.as_u16(),
            body,
        });
    }

    let mut decoder = Utf8Decoder::default();
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let text = decoder.push(&chunk.map_err(AiRequestError::network)?);
        if !text.is_empty() {
            on_event
                .send(AiStreamEvent::Chunk(text))
                .map_err(AiRequestError::other)?;
        }
    }
    let rest = decoder.finish();
    if !rest.is_empty() {
        on_event
            .send(AiStreamEvent::Chunk(rest))
            .map_err(AiRequestError::other)?;
    }
    on_event
        .send(AiStreamEvent::End)
        .map_err(AiRequestError::other)
}

/// Sends `body` to the provider's API and streams the response body through
/// `on_event`. `id` names the request for `cancel_ai_request`.
#[tauri::command]
pub async fn ai_request(
    window: WebviewWindow,
    requests: State<'_, AiRequests>,
    id: String,
    provider: Provider,
    body: String,
    on_event: Channel<AiStreamEvent>,
) -> Result<(), AiRequestError> {
    api_key::check_window(&window).map_err(AiRequestError::other)?;

    // Registered before the key is read, since reading it can wait for the
    // user to unlock the keychain, and the request may be stopped meanwhile.
    let (cancel, cancelled) = oneshot::channel();
    requests
        .0
        .lock()
        .map_err(AiRequestError::other)?
        .insert(id.clone(), cancel);

    let request = async {
        let api_key = read_api_key(provider).await?;
        send(provider, api_key, body, &on_event).await
    };
    let result = tokio::select! {
        result = request => result,
        _ = cancelled => Err(AiRequestError::Cancelled),
    };

    if let Ok(mut requests) = requests.0.lock() {
        requests.remove(&id);
    }
    result
}

/// Stops the request named `id`. Does nothing when it already ended.
#[tauri::command]
pub fn cancel_ai_request(requests: State<'_, AiRequests>, id: String) {
    let cancel = requests
        .0
        .lock()
        .ok()
        .and_then(|mut requests| requests.remove(&id));
    if let Some(cancel) = cancel {
        let _ = cancel.send(());
    }
}

/// Sends a GET request to the provider's Models API, and returns the
/// response body.
async fn get_models(
    provider: Provider,
    api_key: &str,
    params: &[(&str, &str)],
) -> Result<String, AiRequestError> {
    let (url, headers) = request_parts(provider, Endpoint::Models, api_key);
    let models_url =
        reqwest::Url::parse_with_params(&url, params).map_err(AiRequestError::other)?;
    let mut request = client()?.get(models_url);
    for (name, value) in headers {
        request = request.header(name, value);
    }
    let response = request.send().await.map_err(AiRequestError::network)?;
    let status = response.status();
    let body = response.text().await.map_err(AiRequestError::network)?;
    if !status.is_success() {
        return Err(AiRequestError::Http {
            status: status.as_u16(),
            body,
        });
    }
    Ok(body)
}

/// Checks that the API accepts `key`, before it is saved, by listing one
/// model with it.
#[tauri::command]
pub async fn check_ai_api_key(
    window: WebviewWindow,
    provider: Provider,
    key: String,
) -> Result<(), AiRequestError> {
    api_key::check_window(&window).map_err(AiRequestError::other)?;
    let key = key.trim();
    let params: &[(&str, &str)] = match provider {
        Provider::Anthropic => &[("limit", "1")],
        // The list comes in one page, so there is no shorter request.
        Provider::OpenAi => &[],
        Provider::Google => &[("pageSize", "1")],
    };
    get_models(provider, key, params).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sends_anthropic_requests_to_its_api_with_the_key() {
        let (url, headers) = request_parts(
            Provider::Anthropic,
            Endpoint::Messages { model: "" },
            "sk-ant-key",
        );
        assert_eq!(url, "https://api.anthropic.com/v1/messages");
        assert!(headers.contains(&("x-api-key", "sk-ant-key".to_string())));
        assert!(headers.contains(&("anthropic-version", "2026-10-21".to_string())));
        assert!(headers.contains(&(
            "anthropic-beta",
            "server-side-fallback-2026-07-01".to_string()
        )));
    }

    #[test]
    fn lists_anthropic_models_from_its_api_with_the_key() {
        let (url, headers) = request_parts(Provider::Anthropic, Endpoint::Models, "sk-ant-key");
        assert_eq!(url, "https://api.anthropic.com/v1/models");
        assert!(headers.contains(&("x-api-key", "sk-ant-key".to_string())));
        assert!(headers.contains(&("anthropic-version", "2026-10-21".to_string())));
    }

    #[test]
    fn sends_openai_requests_to_its_api_with_the_key() {
        let (url, headers) =
            request_parts(Provider::OpenAi, Endpoint::Messages { model: "" }, "sk-key");
        assert_eq!(url, "https://api.openai.com/v1/responses");
        assert!(headers.contains(&("authorization", "Bearer sk-key".to_string())));
        assert!(headers.contains(&("content-type", "application/json".to_string())));
    }

    #[test]
    fn lists_openai_models_from_its_api_with_the_key() {
        let (url, headers) = request_parts(Provider::OpenAi, Endpoint::Models, "sk-key");
        assert_eq!(url, "https://api.openai.com/v1/models");
        assert_eq!(
            headers,
            vec![("authorization", "Bearer sk-key".to_string())]
        );
    }

    #[test]
    fn sends_gemini_requests_to_the_model_s_url_with_the_key() {
        let (url, headers) = request_parts(
            Provider::Google,
            Endpoint::Messages {
                model: "gemini-3.6-flash",
            },
            "AIza-key",
        );
        assert_eq!(
            url,
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:streamGenerateContent?alt=sse"
        );
        assert!(headers.contains(&("x-goog-api-key", "AIza-key".to_string())));
        assert!(headers.contains(&("content-type", "application/json".to_string())));
    }

    #[test]
    fn lists_gemini_models_from_its_api_with_the_key() {
        let (url, headers) = request_parts(Provider::Google, Endpoint::Models, "AIza-key");
        assert_eq!(
            url,
            "https://generativelanguage.googleapis.com/v1beta/models"
        );
        assert_eq!(headers, vec![("x-goog-api-key", "AIza-key".to_string())]);
    }

    #[test]
    fn takes_the_model_out_of_a_gemini_request() {
        let (model, body) = split_model(
            Provider::Google,
            r#"{"model":"gemini-3.6-flash","contents":[]}"#.to_string(),
        )
        .unwrap();
        assert_eq!(model, "gemini-3.6-flash");
        assert_eq!(body, r#"{"contents":[]}"#);
    }

    #[test]
    fn keeps_the_body_of_other_requests() {
        let body = r#"{"model":"gpt-6-astra"}"#.to_string();
        assert_eq!(
            split_model(Provider::OpenAi, body.clone()).unwrap(),
            (String::new(), body)
        );
    }

    #[test]
    fn rejects_a_model_that_would_change_the_url() {
        for body in [
            r#"{"contents":[]}"#,
            r#"{"model":""}"#,
            r#"{"model":"../files"}"#,
            r#"{"model":"gemini?alt=json"}"#,
            r#"{"model":"a/b"}"#,
            r#"{"model":".."}"#,
            r#"{"model":3}"#,
        ] {
            assert!(
                split_model(Provider::Google, body.to_string()).is_err(),
                "{body}"
            );
        }
    }

    #[test]
    fn decodes_characters_cut_between_chunks() {
        let bytes = "見出し".as_bytes();
        let mut decoder = Utf8Decoder::default();
        let mut text = String::new();
        for byte in bytes {
            text.push_str(&decoder.push(&[*byte]));
        }
        text.push_str(&decoder.finish());
        assert_eq!(text, "見出し");
    }

    #[test]
    fn replaces_invalid_bytes() {
        let mut decoder = Utf8Decoder::default();
        assert_eq!(decoder.push(b"a\xffb"), "a\u{FFFD}b");
        // An incomplete character at the very end is replaced too.
        assert_eq!(decoder.push(b"c\xe8"), "c");
        assert_eq!(decoder.finish(), "\u{FFFD}");
    }

    #[test]
    fn serializes_events_and_errors_for_the_webview() {
        assert_eq!(
            serde_json::to_value(AiStreamEvent::Chunk("data".to_string())).unwrap(),
            serde_json::json!({ "event": "chunk", "data": "data" })
        );
        assert_eq!(
            serde_json::to_value(AiStreamEvent::End).unwrap(),
            serde_json::json!({ "event": "end" })
        );
        assert_eq!(
            serde_json::to_value(AiRequestError::Http {
                status: 401,
                body: "{}".to_string()
            })
            .unwrap(),
            serde_json::json!({ "code": "http", "status": 401, "body": "{}" })
        );
        assert_eq!(
            serde_json::to_value(AiRequestError::NoApiKey).unwrap(),
            serde_json::json!({ "code": "no_api_key" })
        );
    }
}
