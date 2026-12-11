# Chromium extension popup

The toolbar action opens a compact popup for the active HTTP or HTTPS tab. The popup is an extension-only control surface; the userscript distribution continues to use its in-page launcher and userscript-manager menu command.

## Controls

- **Launch Gallery Mode / Exit Gallery Mode** toggles the current tab's application through its already-injected content script.
- **Show in-page launcher** controls the page launcher's persistent visibility preference. The in-page button appears only when media has been discovered and Gallery Mode is closed; hiding it does not close an open gallery. The checkbox represents the saved visibility preference, so it remains checked while the gallery is open even though the launcher is temporarily hidden.
- **Position** moves the in-page launcher to one of eight positions around the viewport perimeter. A custom drag is represented as `Custom` in the dropdown.
- **Media summary** reports the current duplicate-adjusted discovered item total and image/video counts. It distinguishes a scan in progress from a completed scan with no supported items.

The popup queries the active tab instead of maintaining its own state. Content-script state updates are broadcast while the popup is open, so discovery counts and gallery status remain current. If the tab does not have a responsive content script or is browser-restricted, controls are disabled and the popup explains that Gallery Mode is unavailable.

## Launcher position model

The launcher position is persisted inside the existing installation-scoped preferences object as an edge plus a normalised offset between 0 and 1. Offsets represent left-to-right movement on the top/bottom edges and top-to-bottom movement on left/right edges. This keeps custom positions meaningful after viewport resizing and across pages. The eight popup presets correspond to edge endpoints and centres.

The Grid/Details close button is a separate fixed control and is not affected by launcher visibility, drag state or saved launcher position.
