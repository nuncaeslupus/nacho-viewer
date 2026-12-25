use tauri::{plugin::TauriPlugin, Manager, Runtime};
use url::Url;

/// A second lock behind the page's own link handling: no window ever leaves the app's pages.
pub fn guard<R: Runtime>() -> TauriPlugin<R> {
    tauri::plugin::Builder::new("navigation-guard")
        .on_navigation(|webview, url| {
            let dev = webview.config().build.dev_url.as_ref();
            is_app_url(url, dev.filter(|_| tauri::is_dev()))
        })
        .build()
}

/// The app's origin is `tauri://localhost`, or `http(s)://tauri.localhost` on Windows; `dev` is
/// the dev server's, when it serves the frontend.
fn is_app_url(url: &Url, dev: Option<&Url>) -> bool {
    let app = match url.scheme() {
        "tauri" => url.host_str() == Some("localhost"),
        "http" | "https" => url.host_str() == Some("tauri.localhost"),
        _ => false,
    };
    // An opaque origin (`file:`, `data:`) never equals another, so only a web dev URL matches.
    (app && url.port().is_none()) || dev.is_some_and(|dev| dev.origin() == url.origin())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn allowed(url: &str, dev: Option<&str>) -> bool {
        let dev = dev.map(|d| Url::parse(d).unwrap());
        is_app_url(&Url::parse(url).unwrap(), dev.as_ref())
    }

    #[test]
    fn test_navigation_guard_allows_only_app_origin() {
        for ok in [
            "tauri://localhost",
            "tauri://localhost/index.html#a",
            "http://tauri.localhost/",
            "https://tauri.localhost/",
        ] {
            assert!(allowed(ok, None), "{ok}");
        }
        for bad in [
            "https://example.com/",
            "http://localhost/",
            "http://localhost:1420/",
            "http://tauri.localhost:8080/",
            "http://tauri.localhost.example.com/",
            "http://tauri.localhost@example.com/",
            "tauri://example.com/",
            "image://localhost/n/a.png",
            "file:///etc/passwd",
            "data:text/html,x",
            "about:blank",
        ] {
            assert!(!allowed(bad, None), "{bad}");
        }
    }

    #[test]
    fn test_navigation_guard_allows_the_dev_server_in_dev() {
        let dev = Some("http://localhost:1420/");
        assert!(allowed("http://localhost:1420/index.html", dev));
        assert!(!allowed("http://localhost:1421/", dev));
        assert!(!allowed("https://example.com/", dev));
    }
}
