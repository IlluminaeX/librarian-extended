# Changelog

All notable changes to Librarian Extended are listed here, newest first.
Every release adds a section for its version.

## v1.1.2

### Fixed
- Updates are no longer listed for themes or plugins that have been uninstalled.

## v1.1.1

### Fixed
- A blocked GitHub update now stays in the blocked list (it used to appear for a split second and vanish).
- The Updates page refreshes itself when the update list changes, so it no longer ends up blank or showing GitHub updates under a "No updates" message.
- "See Blocked Updates" lines up with the right edge of the update cards.

## v1.1.0

### Changed
- GitHub updates now appear on the Updates page in their own section, with their own Download (GitHub icon) and Skip buttons, and join Millennium's "Themes"/"Plugins" heading so the page reads as one list. Millennium's own updater is no longer involved in them.

### Fixed
- "See Blocked Updates" is available again when updates are pending. It sits at the right of the page title.
- Popout sidebar hover no longer draws a box around the Updates label.

## v1.0.2

### Fixed
- Updating a plugin installed from GitHub no longer fails with "Failed to update ...". The Update button on those rows now always uses this plugin's own updater instead of Millennium's.
- GitHub updates now have the Skip button too, and skipped ones appear in the blocked list where they can be unblocked.

## v1.0.1

### Fixed
- The Updates button is back at the bottom of the Millennium window's sidebar (rounded, glowing while updates are pending). Steam's latest update renamed the sidebar elements the styling relied on.
- Sidebar hover tint, opening a specific page from an update notification, and page title changes also work again after that Steam update.

## v1.0.0

First release.

### Added
- Popout Millennium window with Plugins, Themes, Updates and settings pages, in Steam's own Settings style.
- Millennium button in the Steam menu bar, Steam menu and tray menu; Millennium's own entries are replaced or hidden.
- Restart item in the Steam menu and tray menu.
- Search, filters and sorting on the Plugins and Themes lists.
- Pin plugins and themes to the top of their lists.
- Load plugins and themes from an archive (.zip, .7z, .rar) and export any of them as a .zip.
- Install from GitHub: paste a repository or release link. Items installed this way are tracked by release tag.
- GitHub updates appear on Millennium's own Updates page and in its launch notification. Nothing installs until you press Update.
- Optional GitHub personal access token for the rate limit, stored encrypted on your PC only.
- Skip button for update rows, "Updates" button at the bottom of the sidebar, and a shorter "Settings" heading.
- Works with the current Steam client (menus, menu bar and Settings window are found without relying on Steam's class names).

### Safety
- Plugins and themes managed by Millennium's store or by git are never replaced by a GitHub install or update.
- Archives with paths that escape their folder (`..`) or reparse points are refused.
