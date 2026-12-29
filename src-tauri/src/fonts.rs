//! The fonts installed on this computer. Drawing happens in the web view, which
//! finds fonts through the same system service. Their files are read only for
//! the outlines of letters in PDF files.

use tauri::ipc::Response;

/// Larger files are left alone. Letters then become pictures.
#[cfg(windows)]
const MAX_FONT_BYTES: usize = 100 * 1024 * 1024;

/// Quotes and line breaks would end the name in a style sheet.
fn usable(name: &str) -> bool {
    !name.trim().is_empty()
        && name.chars().count() <= 100
        && !name.contains(['"', '\\'])
        && !name.contains(char::is_control)
}

fn sorted(names: impl Iterator<Item = String>) -> Vec<String> {
    let mut names: Vec<String> = names.filter(|n| usable(n)).collect();
    names.sort_by_cached_key(|n| n.to_lowercase());
    names.dedup();
    names
}

/// Names of all font families, in the language of the system where they have one.
#[tauri::command]
pub async fn list_fonts() -> Vec<String> {
    #[cfg(windows)]
    let names =
        dwrote::FontCollection::system().families_iter().filter_map(|f| f.family_name().ok());
    #[cfg(not(windows))]
    let names = std::iter::empty();
    sorted(names)
}

/// The font that the system chooses for a family, or nothing when there is none.
/// The first byte is its place in the file. The second one tells what has to be
/// made up: 1 for bold and 2 for slanted letters.
#[cfg(windows)]
fn read_font(family: &str, weight: u32, italic: bool) -> Option<Vec<u8>> {
    use dwrote::{FontCollection, FontStretch, FontStyle, FontWeight};
    let family = FontCollection::system().font_family_by_name(family).ok()??;
    let style = if italic { FontStyle::Italic } else { FontStyle::Normal };
    let font = family
        .first_matching_font(FontWeight::from_u32(weight), FontStretch::Normal, style)
        .ok()?;
    let simulated = font.simulations() as u8;
    let face = font.create_font_face();
    let files = face.files().ok()?;
    let [file] = files.as_slice() else { return None };
    let data = file.font_file_bytes().ok()?;
    let index = u8::try_from(face.get_index()).ok()?;
    if data.len() > MAX_FONT_BYTES {
        return None;
    }
    let mut out = Vec::with_capacity(data.len() + 2);
    out.extend([index, simulated]);
    out.extend(data);
    Some(out)
}

#[cfg(not(windows))]
fn read_font(_: &str, _: u32, _: bool) -> Option<Vec<u8>> {
    None
}

#[tauri::command(async)]
pub fn font_file(family: String, weight: u32, italic: bool) -> Response {
    Response::new(read_font(&family, weight.clamp(1, 1000), italic).unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_only_names_that_fit_into_a_style_sheet() {
        let names = ["Meiryo", "arial", "a\"b", "a\\b", "a\nb", " ", "Meiryo"];
        assert_eq!(sorted(names.iter().map(|n| n.to_string())), ["arial", "Meiryo"]);
    }

    #[cfg(windows)]
    #[test]
    fn reads_the_file_of_a_font() {
        let font = read_font("Arial", 700, false).expect("Arial");
        assert_eq!(font[..6], [0, 0, 0, 1, 0, 0]);
        assert!(read_font("No such font 1", 400, false).is_none());
    }

    #[cfg(windows)]
    #[tokio::test]
    async fn finds_the_fonts_of_windows() {
        assert!(list_fonts().await.iter().any(|n| n == "Arial"));
    }
}
