use super::*;

pub(super) fn provider_url(url: &str) -> Result<String> {
    let port = env::var("LOGIOS_TEST_FIXTURES")?.parse::<u16>()?;
    ensure!(port > 0);
    Ok(format!("http://127.0.0.1:{port}/{url}"))
}

// Only the test executable contains this entry point. The UI test launches
// an isolated process and provides a loopback port for synthetic providers.
#[test]
#[ignore = "started by tests/connections-ui.mjs"]
fn fixture_server() -> Result<()> {
    provider_url("check")?;
    ensure!(env::var("LOGIOS_HOME").is_ok());
    execute("serve".into())
}

#[test]
fn edit_forms_never_echo_credentials() {
    for k in services::CATALOG.as_object().unwrap().keys() {
        let v = cards::target(
            k,
            &json!({"secret":"fixture-only","url":"https://example.test"}),
        );
        assert!(!v.to_string().contains("fixture-only"));
    }
}
#[test]
fn url_and_token_boundaries() {
    for url in [
        "http://example.test",
        concat!("https://", "user:pass@example.test"),
        "https://example.test/#secret",
        "file:///tmp",
        "https://example.test/?token=123",
    ] {
        assert!(services::validate_url(url, "custom").is_err());
    }
    assert!(services::validate_url("http://127.0.0.1:8080", "custom").is_ok());
    assert!(cards::validate("github", &json!({"repo":"owner/.."})).is_err());
    assert!(
        cards::validate(
            "custom",
            &json!({
                "name": "A",
                "url": "https://example.test",
                "mode": "health",
                "endpoint": "https://other.test/",
            })
        )
        .is_err()
    );
}
#[test]
fn exact_mail_identity_and_single_recipient() {
    assert!(mail::valid("hello@example.test"));
    for addr in [
        "a@example.test,b@example.test",
        "user <a@example.test>",
        "a@example.test\r\nBcc: other@example.test",
    ] {
        assert!(!mail::valid(addr));
    }
    let id = mail::account_id(&json!({"user":"someone","host":"inbox"}));
    assert_eq!(id, hash(r#"["inbox","someone"]"#)[..20]);
}
#[test]
fn suggestions_reject_non_catalog_actions() {
    assert_eq!(
        chat::suggestions("```json\n[\"chat\",\"inbox\"]\n```").unwrap(),
        ["chat", "inbox"]
    );
    for bad in [
        "[]",
        r#"["chat","ssh"]"#,
        r#"{"command":"install"}"#,
        r#"["custom-private"]"#,
        r#"["send"]"#,
        "Use your API key",
    ] {
        assert!(chat::suggestions(bad).is_none());
    }
}
#[test]
fn gateway_discovery_does_not_opt_in_to_chat() {
    let mut data = json!({"plugins":{"hermes":{"url":"https://example.test"}}});
    let list = [json!({"id":"hermes","name":"Hermes","models":["primary"]})];
    for services in [&list[..], &[]] {
        let options = chat::options(&data, services);
        assert!(options["current"].is_null());
        assert_eq!(options["chatStatus"], "unselected");
    }
    data["routes"] = json!({"chat":"hermes"});
    assert_eq!(chat::options(&data, &list)["chatStatus"], "untested");
    assert_eq!(chat::options(&data, &[])["chatStatus"], "unavailable");
}
#[test]
fn model_defaults_do_not_route_mail_to_external_services() {
    let d = json!({"plugins":{"compatible":{"url":"https://example.test"}}});
    let o = chat::options(
        &d,
        &[json!({"id":"compatible","name":"API","models":["test"]})],
    );
    assert_eq!(o["routes"]["chat"], "off");
    assert_eq!(o["routes"]["mail"], "off");
    assert_eq!(o["routes"]["vision"], "off");
}
#[test]
fn starter_models_need_explicit_mail_and_photo_routes() {
    let list = [json!({"id":"ollama","name":"Ollama",
        "models":["qwen3:4b-instruct-2507-q4_K_M","qwen3-vl:2b"]})];
    let defaults = chat::options(&json!({}), &list);
    assert_eq!(defaults["routes"]["mail"], "off");
    assert_eq!(defaults["routes"]["vision"], "off");
    let routes = json!({"mail":"local:qwen3:4b-instruct-2507-q4_K_M","vision":"local:qwen3-vl:2b"});
    let saved = chat::options(&json!({"routes":routes}), &list);
    for task in ["mail", "vision"] {
        assert_eq!(saved["routes"][task], routes[task]);
    }
}
#[test]
fn short_lived_credentials_reject_empty_inputs() {
    assert!(!equals("", ""));
    assert!(!equals("invalid", ""));
    assert!(!hex_id("abcd", 64));
    assert!(hex_id(&random(), 64));
}

use lettre::transport::smtp::{
    AsyncSmtpTransportBuilder,
    client::{Certificate, Tls, TlsParameters},
};
use tokio_rustls::rustls::RootCertStore;

fn test_cert(host: &str) -> Result<Vec<u8>> {
    ensure!(host == "127.0.0.1");
    Ok(STANDARD.decode(env::var("LOGIOS_TEST_CERT")?)?)
}
pub(super) fn imap(host: &str) -> Result<(u16, RootCertStore)> {
    let mut store = RootCertStore::empty();
    store.add(test_cert(host)?.into())?;
    Ok((env::var("LOGIOS_TEST_IMAP")?.parse()?, store))
}
pub(super) fn smtp(
    transport: AsyncSmtpTransportBuilder,
    host: &str,
) -> Result<AsyncSmtpTransportBuilder> {
    let tls = TlsParameters::builder(host.to_owned())
        .add_root_certificate(Certificate::from_der(test_cert(host)?)?)
        .build()?;
    Ok(transport
        .port(env::var("LOGIOS_TEST_SMTP")?.parse()?)
        .tls(Tls::Wrapper(tls)))
}
