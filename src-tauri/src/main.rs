// Hide the console window on Windows release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod settings;
mod uninstall;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(commands::AppState::default())
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::launch_paths,
            commands::load_settings,
            commands::save_settings,
            commands::scan_paths,
            commands::preview_destination,
            commands::start_conversion,
            commands::cancel_conversion,
            commands::open_folder,
            commands::open_link,
            commands::check_for_updates,
            commands::download_update,
            commands::cancel_download,
            commands::installed_packs,
            commands::remove_pack,
            commands::app_size,
            commands::install_info,
            commands::uninstall_app,
        ])
        .run(tauri::generate_context!())
        .expect("WebCleave failed to start");
}
