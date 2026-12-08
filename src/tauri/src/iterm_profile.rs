//! The user's default iTerm2 profile (font, colors, cursor, keys), so the
//! embedded terminal looks and types like iTerm.

use plist::{Dictionary, Value};
use serde::Serialize;
use std::collections::BTreeMap;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ItermProfile {
    /// PostScript name, e.g. `JetBrainsMono-Medium`.
    font_family: String,
    font_size: f64,
    /// The font's family and weight for CSS, e.g. `JetBrains Mono` / 500.
    css_family: Option<String>,
    font_weight: u16,
    /// iTerm's cell in points, spacing included: xterm is sized to match.
    cell_width: Option<f64>,
    cell_height: Option<f64>,
    /// iTerm's "Vertical/Horizontal Spacing" multipliers on the font's cell.
    line_height: f64,
    letter_spacing: f64,
    /// "Brighten bold text" and "Use bold font".
    bright_bold: bool,
    bold_font: bool,
    cursor_style: &'static str,
    cursor_blink: bool,
    option_is_meta: bool,
    scrollback: u32,
    light: BTreeMap<&'static str, String>,
    dark: BTreeMap<&'static str, String>,
}

/// xterm theme key ← iTerm color key.
const COLORS: [(&str, &str); 22] = [
    ("foreground", "Foreground Color"),
    // Not an xterm key: iTerm paints bold default-color text in it.
    ("bold", "Bold Color"),
    ("cursor", "Cursor Color"),
    ("cursorAccent", "Cursor Text Color"),
    ("selectionBackground", "Selection Color"),
    ("selectionForeground", "Selected Text Color"),
    ("black", "Ansi 0 Color"),
    ("red", "Ansi 1 Color"),
    ("green", "Ansi 2 Color"),
    ("yellow", "Ansi 3 Color"),
    ("blue", "Ansi 4 Color"),
    ("magenta", "Ansi 5 Color"),
    ("cyan", "Ansi 6 Color"),
    ("white", "Ansi 7 Color"),
    ("brightBlack", "Ansi 8 Color"),
    ("brightRed", "Ansi 9 Color"),
    ("brightGreen", "Ansi 10 Color"),
    ("brightYellow", "Ansi 11 Color"),
    ("brightBlue", "Ansi 12 Color"),
    ("brightMagenta", "Ansi 13 Color"),
    ("brightCyan", "Ansi 14 Color"),
    ("brightWhite", "Ansi 15 Color"),
];

fn hex(color: &Dictionary) -> Option<String> {
    let part = |key: &str| -> Option<u8> {
        let v = color.get(key)?.as_real()?;
        Some((v.clamp(0.0, 1.0) * 255.0).round() as u8)
    };
    Some(format!(
        "#{:02x}{:02x}{:02x}",
        part("Red Component")?,
        part("Green Component")?,
        part("Blue Component")?
    ))
}

fn theme(profile: &Dictionary, suffix: &str) -> BTreeMap<&'static str, String> {
    COLORS
        .iter()
        .filter_map(|(xterm, iterm)| {
            let color = profile
                .get(&format!("{iterm}{suffix}"))
                .or_else(|| profile.get(*iterm))?
                .as_dictionary()?;
            Some((*xterm, hex(color)?))
        })
        .collect()
}

fn from_profile(profile: &Dictionary) -> ItermProfile {
    let num = |key: &str| profile.get(key).and_then(|v| v.as_real().or(v.as_signed_integer().map(|i| i as f64)));
    let (font_family, font_size) = profile
        .get("Normal Font")
        .and_then(Value::as_string)
        .and_then(|font| font.rsplit_once(' '))
        .and_then(|(name, size)| Some((name.to_string(), size.parse().ok()?)))
        .unwrap_or_else(|| ("Menlo-Regular".into(), 13.0));
    let separate = profile
        .get("Use Separate Colors for Light and Dark Mode")
        .and_then(Value::as_boolean)
        .unwrap_or(false);
    let unlimited = profile.get("Unlimited Scrollback").and_then(Value::as_boolean) == Some(true);
    ItermProfile {
        font_family,
        font_size,
        css_family: None,
        font_weight: 400,
        cell_width: None,
        cell_height: None,
        line_height: num("Vertical Spacing").unwrap_or(1.0),
        letter_spacing: num("Horizontal Spacing").unwrap_or(1.0),
        bright_bold: profile.get("Use Bright Bold").and_then(Value::as_boolean).unwrap_or(true),
        bold_font: profile.get("Use Bold Font").and_then(Value::as_boolean).unwrap_or(true),
        // iTerm: 0 underline, 1 vertical bar, 2 box (its default).
        cursor_style: match num("Cursor Type").map(|v| v as i64) {
            Some(0) => "underline",
            Some(1) => "bar",
            _ => "block",
        },
        cursor_blink: profile.get("Blinking Cursor").and_then(Value::as_boolean).unwrap_or(false),
        // 2 = "Esc+", the setting that makes Option act as Meta.
        option_is_meta: num("Option Key Sends").map(|v| v as i64) == Some(2),
        scrollback: if unlimited { 10_000 } else { num("Scrollback Lines").unwrap_or(1000.0) as u32 },
        light: theme(profile, if separate { " (Light)" } else { "" }),
        dark: theme(profile, if separate { " (Dark)" } else { "" }),
    }
}

/// `~/.config/agentdeck/terminal-theme.json` wins over the iTerm profile:
/// `fontFamily`, `fontSize`, and any xterm theme color (`background`,
/// `foreground`, `red`, `brightBlue`…), applied in light and dark mode.
fn apply_overrides(mut profile: ItermProfile, overrides: &serde_json::Value) -> ItermProfile {
    let Some(map) = overrides.as_object() else { return profile };
    for (key, value) in map {
        match (key.as_str(), value) {
            ("fontFamily", serde_json::Value::String(font)) => profile.font_family = font.clone(),
            ("fontSize", v) if v.is_number() => profile.font_size = v.as_f64().unwrap_or(profile.font_size),
            (_, serde_json::Value::String(color)) if color.starts_with('#') => {
                if let Some(slot) = THEME_KEYS.iter().find(|k| **k == key) {
                    profile.light.insert(*slot, color.clone());
                    profile.dark.insert(*slot, color.clone());
                }
            }
            _ => {}
        }
    }
    profile
}

/// Every xterm theme key an override may set.
const THEME_KEYS: [&str; 23] = [
    "background", "foreground", "bold", "cursor", "cursorAccent", "selectionBackground",
    "selectionForeground", "black", "red", "green", "yellow", "blue", "magenta", "cyan",
    "white", "brightBlack", "brightRed", "brightGreen", "brightYellow", "brightBlue",
    "brightMagenta", "brightCyan", "brightWhite",
];

#[tauri::command]
pub fn iterm_profile() -> Option<ItermProfile> {
    let home = std::path::PathBuf::from(crate::dirs_home()?);
    let overrides = std::fs::read_to_string(home.join(".config/agentdeck/terminal-theme.json"))
        .ok()
        .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok());
    let profile = read_iterm(&home).unwrap_or_else(|| from_profile(&Dictionary::new()));
    // The shipped look first, then the user's own file over it.
    let profile = apply_overrides(profile, &built_in_theme());
    let profile = match overrides {
        Some(o) => apply_overrides(profile, &o),
        None => profile,
    };
    Some(with_font_metrics(profile))
}

/// AgentDeck's default look (One Dark, softened), so a fresh install matches.
fn built_in_theme() -> serde_json::Value {
    serde_json::from_str(include_str!("../defaults/terminal-theme.json")).unwrap_or_default()
}

/// CSS weight from a PostScript style suffix (`JetBrainsMono-Medium` → 500).
fn weight_of(postscript: &str) -> u16 {
    let style = postscript.rsplit_once('-').map_or("", |(_, s)| s).to_ascii_lowercase();
    [("extralight", 200), ("ultralight", 200), ("thin", 100), ("light", 300), ("semibold", 600),
     ("demibold", 600), ("extrabold", 800), ("ultrabold", 800), ("medium", 500), ("black", 900),
     ("heavy", 900), ("bold", 700)]
        .iter()
        .find(|(name, _)| style.starts_with(name))
        .map_or(400, |(_, w)| *w)
}

/// Size the cell the way iTerm does: ceil(ascender − descender + leading)
/// tall and ceil(max advance) wide, each times the profile's spacing, ceiled.
fn with_font_metrics(mut profile: ItermProfile) -> ItermProfile {
    profile.font_weight = weight_of(&profile.font_family);
    #[cfg(target_os = "macos")]
    {
        use objc2_app_kit::NSFont;
        use objc2_foundation::NSString;
        if let Some(font) = NSFont::fontWithName_size(&NSString::from_str(&profile.font_family), profile.font_size) {
            let height = (font.ascender() - font.descender() + font.leading()).ceil();
            let width = font.maximumAdvancement().width.ceil();
            profile.cell_height = Some((height * profile.line_height).ceil());
            profile.cell_width = Some((width * profile.letter_spacing).ceil());
            profile.css_family = font.familyName().map(|n| n.to_string());
        }
    }
    profile
}

fn read_iterm(home: &std::path::Path) -> Option<ItermProfile> {
    let path = home.join("Library/Preferences/com.googlecode.iterm2.plist");
    let prefs = Value::from_file(path).ok()?;
    let prefs = prefs.as_dictionary()?;
    let guid = prefs.get("Default Bookmark Guid").and_then(Value::as_string);
    let profiles = prefs.get("New Bookmarks")?.as_array()?;
    let profile = profiles
        .iter()
        .filter_map(Value::as_dictionary)
        .find(|p| p.get("Guid").and_then(Value::as_string) == guid)
        .or_else(|| profiles.first()?.as_dictionary())?;
    Some(from_profile(profile))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn built_in_theme_parses_and_sets_the_look() {
        let theme = built_in_theme();
        assert!(theme["foreground"].as_str().is_some_and(|c| c.starts_with('#')));
        let p = apply_overrides(from_profile(&Dictionary::new()), &theme);
        assert_eq!(p.dark.get("bold").map(String::as_str), theme["bold"].as_str());
    }

    #[test]
    fn weight_comes_from_the_postscript_style() {
        assert_eq!(weight_of("JetBrainsMono-Medium"), 500);
        assert_eq!(weight_of("JetBrainsMono-ExtraLight"), 200);
        assert_eq!(weight_of("SFMono-Bold"), 700);
        assert_eq!(weight_of("Menlo"), 400);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn cell_matches_iterm_for_menlo() {
        let p = with_font_metrics(apply_overrides(from_profile(&Dictionary::new()), &serde_json::json!({})));
        assert_eq!(p.css_family.as_deref(), Some("Menlo"));
        assert!(p.cell_height.unwrap() >= p.font_size && p.cell_width.unwrap() >= 7.0);
    }

    fn color(r: f64, g: f64, b: f64) -> Value {
        let mut d = Dictionary::new();
        d.insert("Red Component".into(), r.into());
        d.insert("Green Component".into(), g.into());
        d.insert("Blue Component".into(), b.into());
        Value::Dictionary(d)
    }

    #[test]
    fn reads_font_colors_and_keys() {
        let mut p = Dictionary::new();
        p.insert("Normal Font".into(), "JetBrainsMono-Medium 13".into());
        p.insert("Use Separate Colors for Light and Dark Mode".into(), true.into());
        p.insert("Foreground Color (Dark)".into(), color(1.0, 1.0, 1.0));
        p.insert("Foreground Color (Light)".into(), color(0.0, 0.0, 0.0));
        p.insert("Ansi 1 Color".into(), color(1.0, 0.0, 0.0));
        p.insert("Option Key Sends".into(), Value::Integer(2.into()));
        p.insert("Cursor Type".into(), Value::Integer(1.into()));
        let out = from_profile(&p);
        assert_eq!(out.font_family, "JetBrainsMono-Medium");
        assert_eq!(out.font_size, 13.0);
        assert_eq!(out.dark["foreground"], "#ffffff");
        assert_eq!(out.light["foreground"], "#000000");
        assert_eq!(out.dark["red"], "#ff0000"); // falls back to the shared color
        assert!(out.option_is_meta);
        assert_eq!(out.cursor_style, "bar");
    }

    #[test]
    fn overrides_win_over_the_profile() {
        let base = from_profile(&Dictionary::new());
        let out = apply_overrides(
            base,
            &serde_json::json!({"fontFamily":"JetBrainsMono-Regular","background":"#282c34","red":"#b43c2a","bogus":"#000000"}),
        );
        assert_eq!(out.font_family, "JetBrainsMono-Regular");
        assert_eq!(out.dark["background"], "#282c34");
        assert_eq!(out.light["red"], "#b43c2a");
        assert!(!out.dark.contains_key("bogus"));
    }

    #[test]
    fn reads_this_machines_profile_if_any() {
        // Smoke check only: must not panic on a real iTerm plist.
        if let Some(p) = iterm_profile() {
            eprintln!("{}", serde_json::to_string(&p).unwrap());
        }
    }
}
