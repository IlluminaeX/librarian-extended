# Librarian Extended

A [Millennium](https://steambrew.app) plugin for Steam. It puts all of Millennium's plugin and theme settings in a popout window, and adds tools for managing plugins and themes.

## Features

- **Popout window** for Plugins, Themes, Updates and settings, styled like Steam's Settings.
- **Menu entries** in the Steam menu bar, Steam menu and tray menu, plus a **Restart** item.
- **Search, filters, sorting and pinning** for plugins and themes.
- **Load from archive** (.zip, .7z, .rar) and **export as .zip**.
- **Install from GitHub**: paste a repository or release link. The item is tracked by its release tag, and new releases show up on Millennium's Updates page and in its launch notification. Updating is always manual.
- Everything can be switched off in the plugin's settings.

## Install

Copy this folder to `Steam/millennium/plugins/librarian-extended` and restart Steam, or install it from this repository's latest release with another copy of Librarian Extended (Install from GitHub).

## GitHub installs and updates

- Works with public repositories. An optional personal access token (settings, GitHub updates) raises GitHub's rate limit; it is stored encrypted on your PC and only sent to GitHub.
- Plugins and themes installed from Millennium's store or cloned with git are never touched.
- Theme updates apply after a UI reload; plugin updates apply after restarting Steam.

## Changelog

See [CHANGELOG.md](CHANGELOG.md).
