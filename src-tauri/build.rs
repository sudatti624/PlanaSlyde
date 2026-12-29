fn main() {
    // Declaring the commands makes each of them subject to the capability files.
    let commands = &[
        "launch_file",
        "pick_project",
        "pick_save_path",
        "read_project",
        "parse_project",
        "write_project",
        "list_recent",
        "remove_recent",
        "recent_thumbnail",
        "store_recovery",
        "clear_recovery",
        "find_recovery",
        "read_recovery",
        "discard_recovery",
        "pick_media",
        "read_picked",
        "take_picked",
        "begin_media",
        "write_media",
        "finish_media",
        "cancel_media",
        "pick_export",
        "write_export",
        "finish_export",
        "list_fonts",
        "open_presenter",
        "swap_displays",
        "close_presenter",
        "mcp_status",
        "mcp_ready",
        "mcp_configure",
        "mcp_add_client",
        "mcp_rotate_token",
        "mcp_remove_client",
        "mcp_set_permissions",
        "mcp_reply",
        "mcp_test",
    ];
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(commands)),
    )
    .expect("failed to run tauri-build");
}
