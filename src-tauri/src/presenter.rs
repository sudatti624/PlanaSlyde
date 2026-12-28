//! The window with notes and the next slide. It has no capability, so it cannot
//! call any command. It talks to the main window through a broadcast channel.

use std::sync::{Mutex, PoisonError};

use tauri::{
    AppHandle, Manager, Monitor, PhysicalPosition, State, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

use crate::error::{Error, Result};

const LABEL: &str = "presenter";

/// Where the main window was before it moved to the display of the audience.
#[derive(Default)]
pub struct Presenter(Mutex<Option<Home>>);

struct Home {
    position: PhysicalPosition<i32>,
    maximized: bool,
}

impl From<tauri::Error> for Error {
    fn from(e: tauri::Error) -> Self {
        Self::Io(std::io::Error::other(e))
    }
}

fn same(a: &Monitor, b: &Monitor) -> bool {
    a.position() == b.position()
}

fn cover(window: &WebviewWindow, monitor: &Monitor) -> tauri::Result<()> {
    window.unmaximize()?;
    window.set_position(*monitor.position())?;
    window.maximize()
}

/// Opens the window and returns the number of displays. With several of them, the
/// presenter gets the primary one and the audience another, unless the
/// presentation is already visible somewhere.
#[tauri::command(async)]
pub fn open_presenter(
    app: AppHandle,
    window: WebviewWindow,
    presenter: State<'_, Presenter>,
    id: String,
    title: String,
) -> Result<usize> {
    if id.is_empty() || id.len() > 64 || !id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
    {
        return Err(Error::BadRequest);
    }
    if let Some(old) = app.get_webview_window(LABEL) {
        old.destroy()?;
    }
    let monitors = window.available_monitors()?;
    let current = window.current_monitor()?;
    let primary = window.primary_monitor()?;
    let mut place = None;
    if let (Some(current), Some(primary), true) = (&current, &primary, monitors.len() > 1) {
        let other = |than: &Monitor| monitors.iter().find(|m| !same(m, than)).cloned();
        if window.is_fullscreen()? {
            place = if same(current, primary) { other(primary) } else { Some(primary.clone()) };
        } else {
            place = Some(primary.clone());
            if let (true, Some(audience)) = (same(current, primary), other(primary)) {
                let home =
                    Home { position: window.outer_position()?, maximized: window.is_maximized()? };
                presenter.0.lock().unwrap_or_else(PoisonError::into_inner).get_or_insert(home);
                window.unmaximize()?;
                window.set_position(*audience.position())?;
            }
        }
    }
    let url = WebviewUrl::App(format!("index.html?presenter={id}").into());
    let view = WebviewWindowBuilder::new(&app, LABEL, url)
        .title(title)
        .inner_size(1100.0, 700.0)
        .min_inner_size(640.0, 420.0)
        .visible(false)
        .build()?;
    if let Some(monitor) = &place {
        cover(&view, monitor)?;
    }
    view.show()?;
    Ok(monitors.len())
}

#[tauri::command(async)]
pub fn swap_displays(app: AppHandle, window: WebviewWindow) -> Result<()> {
    let view = app.get_webview_window(LABEL).ok_or(Error::BadRequest)?;
    if let (Some(audience), Some(own)) = (window.current_monitor()?, view.current_monitor()?)
        && !same(&audience, &own)
    {
        window.set_fullscreen(false)?;
        window.set_position(*own.position())?;
        window.set_fullscreen(true)?;
        cover(&view, &audience)?;
        view.set_focus()?;
    }
    Ok(())
}

/// Also brings the main window back to where it was.
#[tauri::command(async)]
pub fn close_presenter(
    app: AppHandle,
    window: WebviewWindow,
    presenter: State<'_, Presenter>,
) -> Result<()> {
    close(&app);
    let home = presenter.0.lock().unwrap_or_else(PoisonError::into_inner).take();
    if let Some(home) = home {
        window.set_fullscreen(false)?;
        window.set_position(home.position)?;
        if home.maximized {
            window.maximize()?;
        }
        window.set_focus()?;
    }
    Ok(())
}

pub fn close(app: &AppHandle) {
    if let Some(view) = app.get_webview_window(LABEL) {
        let _ = view.destroy();
    }
}
