//! The fonts installed on this computer. Only their names are read. Drawing
//! happens in the web view, which finds fonts through the same system service.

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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_only_names_that_fit_into_a_style_sheet() {
        let names = ["Meiryo", "arial", "a\"b", "a\\b", "a\nb", " ", "Meiryo"];
        assert_eq!(sorted(names.iter().map(|n| n.to_string())), ["arial", "Meiryo"]);
    }

    #[cfg(windows)]
    #[tokio::test]
    async fn finds_the_fonts_of_windows() {
        assert!(list_fonts().await.iter().any(|n| n == "Arial"));
    }
}
