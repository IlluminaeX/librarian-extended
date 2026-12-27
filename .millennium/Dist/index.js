const MILLENNIUM_IS_CLIENT_MODULE = true;
const pluginName = "librarian-extended";

(function InitializePlugins() {
    (window.PLUGIN_LIST || (window.PLUGIN_LIST = {}))[pluginName] ||= {};
    window.MILLENNIUM_SIDEBAR_NAVIGATION_PANELS ||= {};
})();

const PluginEntryPointMain = function () {
    const API = window.MILLENNIUM_API;
    const React = window.SP_REACT;
    const ReactDOM = window.SP_REACTDOM;
    const LOG = "[librarian-extended]";

    /**
     * MILLENNIUM_INTEGRATION (see CHANGES.md)
     * true : a "Millennium" button (Steam-button look, Millennium logo) is added to the menu bar between "Steam" and "View". It opens
     *        Millennium's own settings pages (General, Plugins, Themes, Quick CSS, Updates, Logs) in a separate popout
     *        window. The "Millennium" item is hidden in the Steam menu.
     *        Plugin/theme *settings* pages live inside that window.
     * false: only the plain "Plugins" + "Themes" settings tabs at the top of Steam's Settings list; Steam menu untouched.
     */
    const MILLENNIUM_INTEGRATION = true;

    const TAB_CLASS = "le-tab";
    const SEP_CLASS = "le-sep";
    const PANEL_CLASS = "le-panel";
    const MILLENNIUM_ROUTE = "/millennium/settings";

    // Material "extension" (puzzle piece) and "palette" icons, used by the plain (non-integrated) tabs
    const ICON_PLUGINS = "M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z";
    const ICON_THEMES = "M12 3a9 9 0 0 0 0 18c.83 0 1.5-.67 1.5-1.5 0-.39-.15-.74-.39-1.01-.23-.26-.38-.61-.38-.99 0-.83.67-1.5 1.5-1.5H16c2.76 0 5-2.24 5-5 0-4.42-4.03-8-9-8zm-5.5 9c-.83 0-1.5-.67-1.5-1.5S5.67 9 6.5 9 8 9.67 8 10.5 7.33 12 6.5 12zm3-4C8.67 8 8 7.33 8 6.5S8.67 5 9.5 5s1.5.67 1.5 1.5S10.33 8 9.5 8zm5 0c-.83 0-1.5-.67-1.5-1.5S13.67 5 14.5 5s1.5.67 1.5 1.5S15.33 8 14.5 8zm3 4c-.83 0-1.5-.67-1.5-1.5S16.67 9 17.5 9s1.5.67 1.5 1.5-.67 1.5-1.5 1.5z";
    // Crescent moon + four-point star (the Millennium logo's moon and star)
    const LOGO_MOON = "M10.7 4.41A8.6 8.6 0 1 0 19.27 15.36A7 7 0 0 1 10.7 4.41z";
    const LOGO_STAR = "M15.2 5.4L15.91 8.09L18.6 8.8L15.91 9.51L15.2 12.2L14.49 9.51L11.8 8.8L14.49 8.09z";
    // the svg is fill="none" in Steam's menu bar button, so each path sets its own fill
    const LOGO_PATHS = `<path d="${LOGO_MOON}" fill="currentColor"/><path d="${LOGO_STAR}" fill="currentColor"/>`;

    const PLAIN_TABS = [
        { key: "plugin-settings", label: "Plugins", svg: ICON_PLUGINS },
        { key: "theme-settings", label: "Themes", svg: ICON_THEMES },
    ];
    // Order of the pages in the Millennium window; titles/icons/content come from Millennium itself.
    // "updates" is last on purpose: it is pinned to the bottom of the sidebar (setting "Updates button at the bottom").
    const MILLENNIUM_ORDER = ["general", "plugins", "themes", "quickcss", "logs", "updates"];
    const MILLENNIUM_ORDER_PLAIN = ["general", "plugins", "themes", "quickcss", "updates", "logs"];

    const h = React.createElement;
    const core = (fn) => API.ffi("core", fn);
    const asList = (r) => (typeof r === "string" ? JSON.parse(r) : r) || [];
    const lastSegment = (route) => route.slice(route.lastIndexOf("/") + 1);

    // re-render the calling component whenever one of the `listeners` sets fires
    function useRerender(listeners) {
        const [, force] = React.useState(0);
        React.useEffect(() => {
            const listener = () => force((n) => n + 1);
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        }, []);
    }

    // Menu items we hide/show (display:none, never removed, so Steam's React keeps every node it owns). `mark` is a
    // data attribute recording that *we* hid it, so only our own hiding is ever undone.
    const hideEl = (el, mark = "leHidden") => { if (el.style.display !== "none") { el.style.display = "none"; el.dataset[mark] = "1"; } };
    const showEl = (el, mark = "leHidden") => { if (el.dataset[mark]) { el.style.display = ""; delete el.dataset[mark]; } };

    // set the text of a cloned menu element: its first text node, else (replaceAll) the whole content or (else) appended
    function setLabel(el, text, replaceAll = true) {
        const node = [...el.childNodes].find((n) => n.nodeType === 3);
        if (node) node.nodeValue = text;
        else if (replaceAll) el.textContent = text;
        else el.append(text);
    }

    // a copy of a Steam menu item with our label and click handler (no Steam handlers: they are not cloned)
    // the element holding a menu's items: Steam used to give it the class "contextMenuContents", newer clients only a hashed one,
    // so it is found as the parent of the first item (items keep "contextMenuItem" / role="menuitem")
    function menuBox(doc) {
        const box = doc.querySelector(".contextMenuContents");
        if (box) return box;
        const item = doc.querySelector(".contextMenuItem, [role=menuitem]");
        return item ? item.parentElement : null;
    }

    function cloneMenuItem(source, label, className, onClick) {
        const item = source.cloneNode(true);
        showEl(item);
        item.classList.add(className);
        setLabel(item, label);
        item.addEventListener("click", onClick);
        return item;
    }

    // ---------- this plugin's own settings ----------
    // Stored in the Steam UI's localStorage; changes apply live (menus are re-checked every few tenths of a second).
    // They are shown as this plugin's settings panel (Millennium's "Configure" for Librarian Extended).
    const SETTINGS_KEY = "librarian-extended.settings";
    const SETTING_GROUPS = [
        { title: "Millennium window", items: [
            { key: "steamMenuMillennium", label: "Steam menu entry", description: "Show Millennium in the Steam menu (top left), opening this window. Millennium's own entry there is always replaced by it or hidden. The menu bar button is always shown, whatever this is set to.", def: true },
            { key: "trayMillennium", label: "Tray menu item", description: "Add Millennium next to Settings in the Steam tray icon's right-click menu.", def: true },
            { key: "libraryManagerMenuItem", label: "Millennium Library Manager in the Steam menu", description: "Show Millennium's own Library Manager entry in the Steam menu. Off: it is removed (Ctrl+2 still opens it).", def: false },
            { key: "updatesAtBottom", label: "Updates button at the bottom", description: "Show Updates as a button at the bottom of the sidebar that glows while updates are available. Off: Updates stays in the normal list.", def: true },
            { key: "redirectMillennium", label: "Open Millennium links in this window", description: "Clicking the \"Updates available\" notification (or any other link to Millennium's own settings page) opens the matching page here instead.", def: true },
            { key: "exportZip", label: "Export as .zip button", description: "Add an icon button on every plugin and theme row that saves its folder as a .zip in your Downloads folder.", def: true },
            { key: "pinning", label: "Pin to top button", description: "Add a pin button on every plugin and theme row. Pinned ones stay at the top of their list (and there is a Pinned filter). Off: the buttons are hidden and pins are ignored (they are kept for later).", def: true },
            { key: "skipUpdates", label: "Skip update button", description: "Replace the collapse arrow on update rows with a button that skips that version. Skipped updates also leave the startup notification.", def: true },
        ] },
        { title: "Restart Steam", items: [
            { key: "steamMenuRestart", label: "Steam menu", description: "Add Restart above Exit in the Steam menu (top left). Replaces Steam Librarian's own Restart item if both are on.", def: true },
            { key: "trayRestart", label: "Tray menu", description: "Add Restart above Exit Steam in the tray icon's right-click menu.", def: true },
        ] },
        { title: "Settings window", items: [
            { key: "renameSettings", label: "Rename \"Steam Settings\" to \"Settings\"", description: "Shorter heading at the top of Steam's Settings window.", def: true },
        ] },
        { title: "GitHub updates", items: [
            { key: "githubAutoCheck", label: "Check GitHub installs for updates on startup", description: "A little after Steam starts, check the plugins and themes you installed from GitHub for a newer release and show a notification if there is one. Nothing is installed until you press Update. Off: check only with the button in this panel.", def: true },
        ] },
    ];
    const readSettings = () => {
        let stored = {};
        try { stored = JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; } catch {}
        const out = {};
        for (const g of SETTING_GROUPS) for (const it of g.items) out[it.key] = typeof stored[it.key] === "boolean" ? stored[it.key] : it.def;
        return out;
    };
    let settings = readSettings();
    const settingListeners = new Set();
    function setSetting(key, value) {
        settings = { ...settings, [key]: value };
        try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch {}
        if (key === "skipUpdates") refilterUpdates();
        settingListeners.forEach((l) => l());
    }

    // ---------- pinned plugins / themes ----------
    // Plugins are identified by their folder-name id (plugin.data.name), themes by theme.native. Kept in localStorage.
    const PINNED_KEY = "librarian-extended.pinned";
    const pinListeners = new Set();
    let pinned = { plugin: [], theme: [] };
    try {
        const stored = JSON.parse(localStorage.getItem(PINNED_KEY)) || {};
        for (const kind of Object.keys(pinned)) if (Array.isArray(stored[kind])) pinned[kind] = stored[kind].filter((s) => typeof s === "string");
    } catch {}
    // pins only count while the setting is on
    const isPinned = (kind, id) => settings.pinning && pinned[kind].includes(id);
    function togglePin(kind, id) {
        const list = pinned[kind];
        pinned = { ...pinned, [kind]: list.includes(id) ? list.filter((x) => x !== id) : [...list, id] };
        try { localStorage.setItem(PINNED_KEY, JSON.stringify(pinned)); } catch {}
        pinListeners.forEach((l) => l());
    }

    // ---------- plugins / themes installed from GitHub ----------
    // The backend does the network work (see backend/main.lua); this keeps the last answer, decides what counts as newer
    // and rate-limits itself so a cheap-looking button cannot burn GitHub's 60 requests an hour.
    const GH_CACHE_KEY = "librarian-extended.gh-cache";
    const GH_TTL = 30 * 60 * 1000;     // a startup check inside this window reuses the last answer
    const GH_MIN_GAP = 10 * 1000;      // the button cannot ask GitHub more often than this
    const ghListeners = new Set();
    let gh = { items: [], time: 0, limitedUntil: 0, busy: false, message: "", updating: {}, tokenSet: false };
    try {
        const stored = JSON.parse(localStorage.getItem(GH_CACHE_KEY));
        if (stored && Array.isArray(stored.items)) gh = { ...gh, items: stored.items, time: Number(stored.time) || 0, limitedUntil: Number(stored.limitedUntil) || 0 };
    } catch {}
    const ghSet = (patch) => {
        gh = { ...gh, ...patch };
        try { localStorage.setItem(GH_CACHE_KEY, JSON.stringify({ items: gh.items, time: gh.time, limitedUntil: gh.limitedUntil })); } catch {}
        ghListeners.forEach((l) => l());
        try { refreshUpdateList(); } catch (e) { console.warn(LOG, e); }
    };
    const ghCall = async (method, payload = {}) => JSON.parse(await window.Millennium.callServerMethod(pluginName, method, { payload: JSON.stringify(payload) }));
    const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const ghToast = (ok, title, body) => API.toaster.toast({
        title, body, duration: 6000, critical: !ok,
        logo: h(ok ? API.IconsModule.Download : API.IconsModule.ExclamationPoint, null),
    });

    // semver-style comparison of two release tags ("v1.2.3", "1.2", "2.0.0-beta.1"); null when either is not a version
    function compareTags(a, b) {
        const parse = (tag) => {
            const m = /^[vV]?(\d+(?:\.\d+)*)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/.exec(String(tag).trim());
            return m ? { nums: m[1].split(".").map(Number), pre: m[2] ? m[2].split(".") : [] } : null;
        };
        const x = parse(a), y = parse(b);
        if (!x || !y) return null;
        for (let i = 0; i < Math.max(x.nums.length, y.nums.length); i++) {
            const d = (x.nums[i] || 0) - (y.nums[i] || 0);
            if (d) return d > 0 ? 1 : -1;
        }
        if (!x.pre.length || !y.pre.length) return x.pre.length === y.pre.length ? 0 : x.pre.length ? -1 : 1; // a release beats its pre-releases
        for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
            if (x.pre[i] === undefined) return -1;
            if (y.pre[i] === undefined) return 1;
            const xn = /^\d+$/.test(x.pre[i]), yn = /^\d+$/.test(y.pre[i]);
            if (xn && yn) { const d = Number(x.pre[i]) - Number(y.pre[i]); if (d) return d > 0 ? 1 : -1; }
            else if (xn !== yn) return xn ? -1 : 1;
            else if (x.pre[i] !== y.pre[i]) return x.pre[i] > y.pre[i] ? 1 : -1;
        }
        return 0;
    }
    // a tag that is not a version at all counts as newer when it differs from the installed one
    function hasUpdate(item) {
        if (item.managed || item.error || !item.latest) return false;
        const c = compareTags(item.latest, item.tag);
        return c === null ? item.latest !== item.tag : c > 0;
    }
    const ghKey = (item) => item.kind + "/" + item.folder;

    async function ghCheck(force, quiet) {
        if (gh.busy) return;
        const now = Date.now();
        if (now < gh.limitedUntil) {
            ghSet({ message: "GitHub's rate limit is used up. Try again after " + clock(gh.limitedUntil) + ", or save a personal access token below." });
            return;
        }
        if (now - gh.time < (force ? GH_MIN_GAP : GH_TTL)) {
            if (force) ghSet({ message: "Checked a few seconds ago. Wait a moment before checking again." });
            return;
        }
        ghSet({ busy: true, message: "" });
        try {
            const result = await ghCall("GithubCheck");
            if (!result.success) { ghSet({ busy: false, message: result.error || "Could not check for updates." }); return; }
            const limited = !!result.limited;
            const found = Array.isArray(result.items) ? result.items : [];
            const pending = found.filter(hasUpdate).length;
            const errors = found.filter((it) => it.error && !limited).length;
            const summary = !found.length ? "Checked at " + clock(Date.now()) + ": nothing is installed from GitHub yet."
                : "Checked at " + clock(Date.now()) + ": " + (pending ? pending + (pending === 1 ? " update" : " updates") + " available." : "everything is up to date.") + (errors ? " " + errors + " could not be checked (see below)." : "");
            if (force && !quiet && !limited) ghToast(!errors, "GitHub updates", summary);
            ghSet({
                busy: false, items: Array.isArray(result.items) ? result.items : [], time: limited ? 0 : Date.now(),
                limitedUntil: limited ? (result.reset ? result.reset * 1000 : Date.now() + 15 * 60 * 1000) : 0,
                message: limited ? "GitHub's rate limit is used up. Try again after " + clock(result.reset ? result.reset * 1000 : Date.now() + 15 * 60 * 1000) + ", or save a personal access token below." : summary,
            });
        } catch (e) {
            console.warn(LOG, e);
            ghSet({ busy: false, message: "Could not check for updates." });
        }
    }

    async function ghUpdate(item, quiet) {
        const key = ghKey(item);
        if (gh.updating[key]) return false;
        ghSet({ updating: { ...gh.updating, [key]: true } });
        let ok = false;
        try {
            const result = await ghCall("GithubUpdate", { kind: item.kind, folder: item.folder });
            ok = !!result.success;
            if (ok) {
                ghSet({ items: gh.items.map((it) => ghKey(it) === key ? { ...it, tag: result.tag, name: result.name || it.name } : it) });
                ghToast(true, (item.name || item.folder) + " updated to " + result.tag,
                    item.kind === "plugin" ? "Restart Steam to load the new version." : "Reload the Steam UI (or restart Steam) to see it.");
            } else if (!quiet) ghToast(false, "Update failed", result.error || "Something went wrong.");
            else console.warn(LOG, "auto-update failed", item.folder, result.error);
        } catch (e) {
            console.warn(LOG, e);
            if (!quiet) ghToast(false, "Update failed", "Something went wrong.");
        }
        const { [key]: _, ...rest } = gh.updating;
        ghSet({ updating: rest });
        return ok;
    }

    // as soon as the plugin loads: look for newer releases, so they are already in the list when Millennium shows its own
    // "updates available" notice (which then counts them; there is no second notification). Installing is always the user's click.
    function ghStartupCheck() {
        if (settings.githubAutoCheck) ghCheck(true, true).catch(() => {});
    }

    async function ghInstall(url) {
        const result = await ghCall("GithubInstall", { url });
        if (result.success) {
            ghSet({ time: 0 }); // the next check must look at the new item
            ghToast(true, (result.replaced ? "Replaced " : "Installed ") + result.name,
                result.tag + (result.kind === "plugin" ? ". Restart Steam to load it." : ". Reload the Steam UI to see it."));
        } else ghToast(false, "Install failed", result.error || "Something went wrong.");
        return result;
    }

    function GithubSettings() {
        useRerender(ghListeners);
        const [token, setToken] = React.useState("");
        const [tokenNote, setTokenNote] = React.useState("");
        React.useEffect(() => {
            ghCall("GithubTokenStatus").then((r) => ghSet({ tokenSet: !!r.set })).catch(() => {});
            ghCheck(false);
        }, []);
        const small = { width: "auto", padding: "0 20px", minHeight: "34px" };
        const items = gh.items;
        const status = (item) => item.managed ? "Updated by Millennium's store"
            : item.error ? item.error
            : hasUpdate(item) ? "" : item.latest ? "Up to date" : "";
        const saveToken = async () => {
            const result = await ghCall("GithubTokenSet", { token: token.trim() });
            if (result.success) { setToken(""); setTokenNote("Token saved."); ghSet({ tokenSet: true, limitedUntil: 0, message: "" }); }
            else setTokenNote(result.error || "Could not save the token.");
        };
        const clearToken = async () => {
            await ghCall("GithubTokenClear");
            setTokenNote("Token removed.");
            ghSet({ tokenSet: false });
        };
        return h(API.DialogControlsSection, null,
            h("div", { className: "SettingsDialogSubHeader" }, "Installed from GitHub"),
            h(API.Field, {
                label: "Check for updates",
                description: gh.message || (gh.time ? "Last checked at " + clock(gh.time) + "." : "Not checked yet."),
            }, h(API.DialogButton, { className: "MillenniumButton", style: small, disabled: gh.busy, onClick: () => ghCheck(true) }, gh.busy ? "Checking..." : "Check now")),
            items.length === 0 && h(API.Field, { label: "Nothing installed from GitHub yet", description: "Use \"Install from GitHub\" on the Plugins or Themes page." }),
            items.map((item) => {
                const update = hasUpdate(item);
                const busy = !!gh.updating[ghKey(item)];
                const versions = (item.tag || "?") + (update ? "  →  " + item.latest : "");
                return h(API.Field, {
                    key: ghKey(item),
                    label: (item.name || item.folder) + " (" + item.kind + ")",
                    description: item.owner + "/" + item.repo + " · " + versions + (status(item) ? " · " + status(item) : ""),
                }, update ? h(API.DialogButton, { className: "MillenniumButton", style: small, disabled: busy, onClick: () => ghUpdate(item, false) }, busy ? "Updating..." : "Update") : null);
            }),
            h(API.Field, {
                label: "GitHub token (optional)",
                description: (gh.tokenSet ? "A token is saved. " : "") + (tokenNote || "Raises GitHub's limit from 60 to 5000 checks an hour. Stored encrypted for your Windows account, outside the plugin folder, and only ever sent to GitHub."),
            }, h("div", { style: { display: "flex", gap: "8px", alignItems: "center" } },
                h("input", { className: "DialogInput DialogTextInputBase", type: "password", placeholder: "ghp_...", value: token, onChange: (e) => setToken(e.target.value), style: { width: "160px" } }),
                h(API.DialogButton, { className: "MillenniumButton", style: small, disabled: !token.trim(), onClick: saveToken }, "Save"),
                gh.tokenSet && h(API.DialogButton, { className: "MillenniumButton", style: small, onClick: clearToken }, "Clear"))));
    }

    function LibrarianSettings() {
        useRerender(settingListeners);
        const skippedCount = Object.keys(skipped).length;
        // same structure Millennium's pages use: a section with a "SettingsDialogSubHeader" title, Fields holding Toggles
        const section = (title, children) => h(API.DialogControlsSection, { key: title },
            h("div", { className: "SettingsDialogSubHeader" }, title), children);
        return h(React.Fragment, null,
            SETTING_GROUPS.map((group) => section(group.title, group.items.map((it) => h(API.Field, {
                key: it.key, label: it.label, description: it.description,
            }, h(API.Toggle, { value: settings[it.key], onChange: (value) => setSetting(it.key, value) }))))),
            h(GithubSettings, { key: "github" }),
            section("Skipped updates", h(API.Field, {
                label: "Skipped updates",
                description: skippedCount ? skippedCount + " skipped. Clearing brings them back the next time Millennium checks." : "Nothing skipped.",
            }, h(API.DialogButton, {
                className: "MillenniumButton", disabled: !skippedCount, style: { width: "auto", padding: "0 20px", minHeight: "34px" },
                onClick: () => { clearSkippedUpdates(); settingListeners.forEach((l) => l()); },
            }, "Clear"))));
    }

    // ---------- Millennium's own settings pages ----------

    const millenniumRoute = () => API.routerHook?.routerState?._routes?.get(MILLENNIUM_ROUTE)?.component;

    // first React element under `el` whose props satisfy `test`
    function findElement(el, test) {
        if (!el || typeof el !== "object") return null;
        if (Array.isArray(el)) { for (const c of el) { const r = findElement(c, test); if (r) return r; } return null; }
        if (el.props && test(el.props)) return el;
        return el.props && el.props.children ? findElement(el.props.children, test) : null;
    }

    // Millennium's route component is a function component returning
    // <Providers><SidebarNavigation pages=[...]/></Providers>. Calling it inside one of our own components
    // (hooks then belong to our component) gives us its `pages` and provider tree without its side-effects,
    // which are all in useEffect and are stubbed for the duration of the call.
    function callMillenniumRoute() {
        const route = millenniumRoute();
        if (!route) return null;
        const real = React.useEffect;
        React.useEffect = () => {};
        try { return route(); } finally { React.useEffect = real; }
    }

    // copy of `el` with the SidebarNavigation element swapped for `replacement`
    function replaceNav(el, replacement) {
        if (Array.isArray(el)) return el.map((c) => replaceNav(c, replacement));
        if (!el || typeof el !== "object" || !el.props) return el;
        if (el.props.pages) return replacement;
        if (el.props.children !== undefined) return React.cloneElement(el, { children: replaceNav(el.props.children, replacement) });
        return el;
    }

    let millenniumState = "idle"; // idle | loading | ready | failed
    let waitingSince = 0;

    function loadMillenniumPages() {
        if (millenniumState !== "idle") return;
        // Millennium registers its route a little after plugins start; wait for it (up to 20s) before giving up
        if (!millenniumRoute()) {
            waitingSince ||= Date.now();
            if (Date.now() - waitingSince > 20000) { millenniumState = "failed"; console.warn(LOG, "Millennium settings route not found; integration disabled"); }
            return;
        }
        millenniumState = "loading";
        function Probe() {
            const tree = callMillenniumRoute();
            const nav = tree && findElement(tree, (p) => p.pages);
            if (nav) {
                const names = nav.props.pages.filter((p) => typeof p !== "string" && p.route).map((p) => lastSegment(p.route));
                if (MILLENNIUM_ORDER.every((n) => names.includes(n))) millenniumState = "ready";
            }
            return null;
        }
        try {
            const root = ReactDOM.createRoot(document.createElement("div"));
            root.render(h(Probe));
            setTimeout(() => {
                if (millenniumState === "loading") { millenniumState = "failed"; console.warn(LOG, "could not read Millennium's settings pages; integration disabled"); }
                try { root.unmount(); } catch {}
            }, 800);
        } catch (e) {
            millenniumState = "failed";
            console.warn(LOG, e);
        }
    }

    // ---------- Plugins page: action buttons instead of the dropdown ----------
    // Millennium's plugin row (class Oo) ends with a "v" dropdown whose menu holds Restart / Configure / Uninstall /
    // Browse local files. We subclass the page (Io) and row (Oo) for *our* copy of the page only, and swap the dropdown
    // for one button per action. Row behaviour (uninstall confirmation etc.) is Millennium's own methods.
    const SVG = {
        restart: "M17.65 6.35A7.958 7.958 0 0 0 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08A5.99 5.99 0 0 1 12 18c-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z",
        trash: "M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z",
        upload: "M9 16h6v-6h4l-7-7-7 7h4v6zm-4 2h14v2H5z",
        download: "M5 20h14v-2H5v2zM19 9h-4V3H9v6H5l7 7 7-7z",
        folder: "M20 6h-8l-2-2H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm0 12H4V8h16v10z",
        pinFilled: "M16 9V4h1c.55 0 1-.45 1-1s-.45-1-1-1H7c-.55 0-1 .45-1 1s.45 1 1 1h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3z",
        pin: "M14 4v5c0 1.12.37 2.16 1 3H9c.65-.86 1-1.9 1-3V4h4m3-2H7c-.55 0-1 .45-1 1s.45 1 1 1h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3V4h1c.55 0 1-.45 1-1s-.45-1-1-1z",
    };

    // Steam's own tooltip component (the one Millennium uses), so themes style our tooltips like every other tooltip
    let tooltipComponent;
    function withTooltip(text, element) {
        if (tooltipComponent === undefined) {
            try { tooltipComponent = API.findModuleExport((e) => typeof e === "function" && String(e).includes("toolTipContent") && String(e).includes("tool-tip-source")) || null; }
            catch { tooltipComponent = null; }
        }
        return tooltipComponent && text ? h(tooltipComponent, { toolTipContent: text, direction: "top" }, element) : element;
    }

    // flat icon buttons for the row actions: no box until hovered, so a row is not a wall of bordered squares
    function IconButton({ title, onClick, disabled, danger, active, children }) {
        return withTooltip(title, h(API.DialogButton, {
            "aria-label": title, disabled, onClick: disabled ? undefined : onClick,
            className: "le-icon-button" + (danger ? " le-danger" : "") + (active ? " le-active" : "") + (disabled ? " le-disabled" : ""),
            style: { width: "30px", height: "30px", minWidth: "30px", padding: 0, display: "flex", alignItems: "center", justifyContent: "center" },
        }, children));
    }
    const pathIcon = (d) => h("svg", { viewBox: "0 0 24 24", width: 18, height: 18, fill: "currentColor" }, h("path", { d }));

    const ROW_CSS = `
        .le-actions { display: flex; align-items: center; gap: 2px; margin-left: 12px; }
        .le-actions .le-icon-button { width: 30px !important; height: 30px !important; min-width: 30px !important; padding: 0 !important; border-radius: 6px !important;
            background: transparent !important; box-shadow: none !important; border: none !important; opacity: 0.6; transition: opacity 0.12s, background-color 0.12s; }
        .le-actions .le-icon-button:hover:not(.le-disabled) { opacity: 1; background: color-mix(in srgb, currentColor 16%, transparent) !important; }
        .le-actions .le-icon-button.le-active { opacity: 1; }
        .le-actions .le-icon-button.le-disabled { opacity: 0.22; cursor: default; }
        .le-actions .le-icon-button.le-danger:hover:not(.le-disabled) { color: #ff6b6b !important; background: rgba(255, 107, 107, 0.16) !important; }
        .le-actions .le-sep { width: 1px; align-self: stretch; margin: 5px 6px; background: currentColor; opacity: 0.18; }
    `;

    // the buttons that replace a row's dropdown, in groups divided by thin lines: `groups` is a list of button lists
    // (empty ones are dropped), then (if `onConfigure`) the Configure cog on its own
    function ActionGroup({ groups, onConfigure }) {
        const ref = React.useRef(null);
        React.useEffect(() => {
            const doc = ref.current && ref.current.ownerDocument;
            if (!doc || doc.getElementById("le-row-css")) return;
            const style = doc.createElement("style");
            style.id = "le-row-css";
            style.textContent = ROW_CSS;
            doc.head.append(style);
        }, []);
        const parts = groups.map((g) => g.filter(Boolean)).filter((g) => g.length);
        if (onConfigure) parts.push([h(IconButton, { key: "configure", title: "Configure", onClick: onConfigure },
            h(API.IconsModule.Settings, { style: { width: "18px", height: "18px" } }))]);
        const out = [];
        parts.forEach((g, i) => { if (i) out.push(h("div", { key: "sep" + i, className: "le-sep" })); out.push(...g); });
        // rows without a Configure cog keep its space, so every row's buttons and toggle line up in columns
        if (!onConfigure && parts.length) out.push(h("div", { key: "nocfg", className: "le-sep", style: { background: "none" } }), h("div", { key: "nocfg2", style: { width: "30px", flex: "none" } }));
        return h("div", { ref, className: "le-actions" }, out);
    }

    // pin / unpin: pinned rows sort to the top of their page (see sortedRows) and carry the "pinned" filter tag
    function PinButton({ kind, id }) {
        useRerender(pinListeners);
        if (!settings.pinning) return null;
        const on = isPinned(kind, id);
        return h(IconButton, { title: on ? "Unpin" : "Pin to top", active: on, onClick: () => togglePin(kind, id) }, pathIcon(on ? SVG.pinFilled : SVG.pin));
    }

    // space-separated tags a row carries in data-le-tags, for the Plugins / Themes filter
    const pendingUpdates = () => (window.PLUGIN_LIST.core && window.PLUGIN_LIST.core.updates) || {};
    function pluginTags({ plugin, isPluginConfigurable }) {
        const { plugins } = pendingUpdates();
        return [plugin.enabled ? "enabled" : "disabled", isPluginConfigurable && "configurable", isPinned("plugin", plugin.data.name) && "pinned",
            Array.isArray(plugins) && plugins.some((p) => p && p.hasUpdate && p.pluginDirectory === plugin.data.name) && "updates"].filter(Boolean).join(" ");
    }
    function themeTags({ theme }) {
        const { themes } = pendingUpdates();
        const active = window.PLUGIN_LIST.core && window.PLUGIN_LIST.core.activeTheme;
        return [active && active.native === theme.native && "active", hasConditions(theme) && "configurable", isPinned("theme", theme.native) && "pinned",
            Array.isArray(themes) && themes.some((t) => t && t.native === theme.native) && "updates"].filter(Boolean).join(" ");
    }

    // saves a plugin / theme folder as a .zip in Downloads (done by this plugin's backend) and says where
    async function exportZip(method, folder) {
        let result;
        try { result = JSON.parse(await window.Millennium.callServerMethod(pluginName, method, { name: folder })); }
        catch (e) { console.warn(LOG, e); result = { success: false, error: "Something went wrong while exporting." }; }
        if (result.cancelled) return;
        API.toaster.toast({
            title: result.success ? "Exported" : "Export failed", body: result.success ? result.path : result.error, duration: 5000, critical: !result.success,
            logo: h(result.success ? API.IconsModule.Download : API.IconsModule.ExclamationPoint, null),
            onClick: result.success ? () => SteamClient.System.OpenLocalDirectoryInSystemExplorer(result.path.replace(/[\\/][^\\/]*$/, "")) : undefined,
        });
    }
    const exportButton = (method, folder) => settings.exportZip && h(IconButton, { key: "le-export", title: "Export as .zip", onClick: () => exportZip(method, folder) }, pathIcon(SVG.upload));

    function PluginActions({ row, openSettings }) {
        const { plugin, isPluginConfigurable, isLegacy } = row.props;
        return h(ActionGroup, {
            onConfigure: isPluginConfigurable && (() => openSettings(plugin.data.name)),
            groups: [
                [h(PinButton, { key: "pin", kind: "plugin", id: plugin.data.name }),
                    h(IconButton, {
                        key: "restart", title: plugin.enabled ? "Restart plugin" : "Enable the plugin to restart it",
                        disabled: !plugin.enabled || isLegacy,
                        onClick: () => core("Core_ReloadPlugin")(plugin.data.name),
                    }, pathIcon(SVG.restart))],
                [exportButton("ExportPluginZip", plugin.path ? plugin.path.split(/[\\/]/).filter(Boolean).pop() : plugin.data.name),
                    h(IconButton, { key: "folder", title: "Browse local files", onClick: () => SteamClient.System.OpenLocalDirectoryInSystemExplorer(plugin.path) }, pathIcon(SVG.folder)),
                    h(IconButton, { key: "trash", title: "Uninstall", danger: true, onClick: () => row.uninstallPlugin() }, pathIcon(SVG.trash))],
            ],
        });
    }

    // Orders a page's rows: pinned rows first, then `first` rows (enabled plugins / the active theme), then the rest, each
    // group alphabetical. The rows are the array child of the page's root element; they keep their own index/key, so
    // their state is unaffected.
    function sortedRows(el, pinnedRow, first, label) {
        const kids = el && el.props && el.props.children;
        const at = Array.isArray(kids) ? kids.findIndex((k) => Array.isArray(k)) : -1;
        if (at < 0) return el;
        const rank = (r) => (pinnedRow(r) ? 2 : 0) + (first(r) ? 1 : 0);
        const rows = [...kids[at]].sort((a, b) => rank(b) - rank(a) || label(a).localeCompare(label(b), undefined, { sensitivity: "base" }));
        return React.cloneElement(el, { children: kids.map((k, i) => (i === at ? rows : k)) });
    }

    let pluginsPageClass; // cache so the class identity is stable between renders
    function buildPluginsPage(Io, go) {
        if (pluginsPageClass && pluginsPageClass.Io === Io) { pluginsPageClass.go = go; return pluginsPageClass; }
        // find the row class by asking the page to build one row (it only reads this.state and a few methods)
        const probe = Io.prototype.renderPluginComponent.call(
            { state: { pluginsWithLogs: new Map(), checkedItems: {}, metrics: new Map(), configurablePluginStore: [] }, handleCheckboxChange() {}, FetchAllPlugins() {} },
            { plugin: { data: { name: "probe", common_name: "probe" } }, index: 0 });
        const Oo = probe && probe.type;
        if (typeof Oo !== "function") return null;
        const holder = { Io, go };
        class MyOo extends followPins(Oo) {
            render() {
                const el = super.render();
                const kids = el && el.props && el.props.children;
                if (!Array.isArray(kids) || kids.length < 2) return el;
                return React.cloneElement(el, {
                    "data-le-tags": pluginTags(this.props),
                    children: [kids[0], h(PluginActions, { key: "le-actions", row: this, openSettings: (n) => holder.go(n) })],
                });
            }
        }
        class MyIo extends followPins(Io) {
            renderPluginComponent(arg) {
                const el = super.renderPluginComponent(arg);
                return el && el.type === Oo ? h(MyOo, { ...el.props, key: el.key }) : el;
            }
            render() {
                return sortedRows(super.render(), (row) => isPinned("plugin", row.props.plugin.data.name), (row) => row.props.plugin.enabled, (row) => String(row.props.plugin.data.common_name || row.props.plugin.data.name));
            }
        }
        holder.Mine = MyIo;
        return (pluginsPageClass = holder);
    }

    // Swap the page class inside `content` (a DialogBody holding one page element) for our subclass from `build`
    function swapPage(content, build, go, what) {
        try {
            const page = content && content.props && content.props.children;
            if (!page || typeof page.type !== "function") return content;
            const built = build(page.type, go);
            return built ? React.cloneElement(content, { children: h(built.Mine, page.props) }) : content;
        } catch (e) {
            console.warn(LOG, "could not add " + what + " action buttons", e);
            return content;
        }
    }
    const withPluginActions = (content, go) => swapPage(content, buildPluginsPage, go, "plugin");
    const withThemeActions = (content, go) => swapPage(content, buildThemesPage, go, "theme");

    // ---------- Themes page: action buttons instead of the dropdown ----------
    // Same idea as the Plugins page: Millennium's theme page (Qs) builds rows (vs) that end in a dropdown with
    // Configure / Browse local files / Uninstall. We subclass both for our copy of the page and swap the dropdown for
    // buttons. The "Use"/"Disable" button stays. Row behaviour (uninstall etc.) is Millennium's own methods.
    function ThemeActions({ row, openSettings }) {
        const { theme } = row.props;
        return h(ActionGroup, {
            onConfigure: hasConditions(theme) && (() => openSettings(theme.native)),
            groups: [
                [h(PinButton, { key: "pin", kind: "theme", id: theme.native })],
                [exportButton("ExportThemeZip", theme.native),
                    h(IconButton, { key: "folder", title: "Browse local files", onClick: () => row.openThemeFolder() }, pathIcon(SVG.folder)),
                    h(IconButton, { key: "trash", title: "Uninstall", danger: true, onClick: () => row.uninstallTheme() }, pathIcon(SVG.trash))],
            ],
        });
    }

    // lets a Millennium row / page class re-render when a pin changes (its tags and sort order depend on it)
    function followPins(Base) {
        return class extends Base {
            componentDidMount() {
                if (super.componentDidMount) super.componentDidMount();
                this.__lePinListener = () => this.forceUpdate();
                pinListeners.add(this.__lePinListener);
                settingListeners.add(this.__lePinListener);
            }
            componentWillUnmount() {
                pinListeners.delete(this.__lePinListener);
                settingListeners.delete(this.__lePinListener);
                if (super.componentWillUnmount) super.componentWillUnmount();
            }
        };
    }

    let themesPageClass;
    function buildThemesPage(Qs, go) {
        if (themesPageClass && themesPageClass.Qs === Qs) { themesPageClass.go = go; return themesPageClass; }
        // the row builder is an instance property set in the constructor, so probe with a throwaway instance
        const probe = new Qs({}).RenderThemeItem({ native: "probe", data: { name: "probe" } }, 0);
        const Vs = probe && probe.type;
        if (typeof Vs !== "function") return null;
        const holder = { Qs, go };
        class MyVs extends followPins(Vs) {
            render() {
                const el = super.render();
                const kids = el && el.props && el.props.children;
                if (!Array.isArray(kids) || kids.length < 2) return el;
                return React.cloneElement(el, {
                    "data-le-tags": themeTags(this.props),
                    children: [...kids.slice(0, -1), h(ThemeActions, { key: "le-actions", row: this, openSettings: (n) => holder.go(n) })],
                });
            }
        }
        class MyQs extends followPins(Qs) {
            constructor(props) {
                super(props);
                const original = this.RenderThemeItem;
                this.RenderThemeItem = (theme, index) => {
                    const el = original(theme, index);
                    return el && el.type === Vs ? h(MyVs, { ...el.props, key: el.key }) : el;
                };
            }
            render() {
                return sortedRows(super.render(), (row) => isPinned("theme", row.props.theme.native), (row) => this.IsActiveTheme(row.props.theme), (row) => String(row.props.theme.data.name || row.props.theme.native));
            }
        }
        holder.Mine = MyQs;
        return (themesPageClass = holder);
    }

    // Some Millennium pages (Updates, Logs) use react-query, whose client normally comes from Steam's app root.
    // Our window lives in its own React root, so provide a client; found by shape because export names are minified.
    let queryWrap;
    function withQueryClient(children) {
        if (queryWrap === undefined) {
            const src = (e) => Function.prototype.toString.call(e);
            const Provider = API.findModuleExport((e) => typeof e === "function" && e.length <= 1 && ((s) => s.length < 600 && /\.mount\(\)/.test(s) && /Provider/.test(s))(src(e)));
            const Client = API.findModuleExport((e) => typeof e === "function" && e.prototype && typeof e.prototype.getQueryCache === "function");
            queryWrap = Provider && Client ? { Provider, client: new Client({ defaultOptions: { queries: { retry: false } } }) } : null;
            if (!queryWrap) console.warn(LOG, "react-query not found; Updates/Logs pages may not render");
        }
        return queryWrap ? h(queryWrap.Provider, { client: queryWrap.client }, children) : children;
    }

    // ---------- skipping updates ----------
    // "Skip update" remembers which version (commit, plus release date for themes) was skipped. An update is hidden
    // while it is that exact version (or, for themes, not newer than it); a newer one shows up again. The filter sits on
    // PLUGIN_LIST.core.updates, which is what Millennium's Updates page, startup notification and our sidebar count
    // all read, so skipped updates drop out of all of them.
    const SKIP_KEY = "librarian-extended.skipped-updates";
    const readSkipped = () => { try { return JSON.parse(localStorage.getItem(SKIP_KEY)) || {}; } catch { return {}; } };
    const writeSkipped = (map) => { try { localStorage.setItem(SKIP_KEY, JSON.stringify(map)); } catch {} };
    let skipped = readSkipped();
    let rawUpdates; // the unfiltered result of Millennium's last update check
    const updateListeners = new Set();

    const themeKey = (t) => "theme:" + t.native;
    const pluginKey = (p) => "plugin:" + p.pluginDirectory;
    function isSkipped(key, item) {
        const entry = skipped[key];
        if (!entry) return false;
        if (item.commit && entry.commit === item.commit) return true;
        return !!(item.date && entry.date && new Date(item.date) <= new Date(entry.date)); // themes carry a release date
    }

    // Plugins / themes installed from GitHub that have a newer release, shaped like Millennium's own update entries so its
    // Updates page, sidebar count and startup notice show them (the Update button on those rows is ours, see patchUpdateRow)
    const ghMessage = (item) => item.tag + " → " + item.latest + ", from github.com/" + item.owner + "/" + item.repo + ".";
    // Millennium copies plugin entries into new row objects (our marker is lost), so a row is also recognised by its message
    function ghItemOf(update) {
        if (!update) return null;
        if (update.__leGithub) return update.__leGithub;
        const text = update.message || update.commitMessage;
        return (text && gh.items.find((it) => hasUpdate(it) && ghMessage(it) === text)) || null;
    }
    function githubEntries() {
        const themes = [], plugins = [];
        for (const item of gh.items.filter(hasUpdate)) {
            const message = ghMessage(item);
            const date = item.published || "";
            if (item.kind === "theme") themes.push({ native: item.folder, name: item.name || item.folder, date: date, message, commit: item.latest, __leGithub: item });
            else {
                const name = item.name || item.folder;
                plugins.push({
                    hasUpdate: true, pluginDirectory: item.folder, commit: item.latest, commitMessage: message, id: "github:" + item.owner + "/" + item.repo,
                    pluginInfo: { common_name: name, name, pluginJson: { name: item.folder, common_name: name }, commitDate: date, commitMessage: message, commitId: item.latest, downloadSize: "", diskUsage: "", format: "loose" },
                    __leGithub: item,
                });
            }
        }
        return { themes, plugins };
    }
    // Millennium keeps listing updates for themes / plugins uninstalled since its last check, so compare with what is on disk.
    // null until read (or if it can't be read): then nothing is hidden
    let installed = null;
    const isInstalledTheme = (t) => !installed || installed.themes.has(String(t.native).toLowerCase());
    const isInstalledPlugin = (p) => !installed || !p.pluginDirectory || installed.plugins.has(String(p.pluginDirectory).toLowerCase());
    async function refreshInstalled() {
        try {
            const themes = asList(await core("Core_FindAllThemes")());
            const plugins = asList(await core("Core_FindAllPlugins")());
            const next = {
                themes: new Set(themes.map((t) => String(t.native).toLowerCase())),
                plugins: new Set(plugins.map((p) => String(p.path).split(/[\\/]/).filter(Boolean).pop().toLowerCase())),
            };
            const same = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));
            if (installed && same(installed.themes, next.themes) && same(installed.plugins, next.plugins)) return;
            installed = next;
            refreshUpdateList();
        } catch (e) { console.warn(LOG, e); }
    }
    function filterUpdates(raw) {
        if (!raw || typeof raw !== "object") return raw;
        const extra = githubEntries();
        const merged = !extra.themes.length && !extra.plugins.length ? raw : {
            ...raw,
            themes: [...(Array.isArray(raw.themes) ? raw.themes : []), ...extra.themes],
            plugins: [...(Array.isArray(raw.plugins) ? raw.plugins : []), ...extra.plugins],
        };
        if (Array.isArray(merged.themes)) merged.themes = merged.themes.filter(isInstalledTheme);
        if (Array.isArray(merged.plugins)) merged.plugins = merged.plugins.map((p) => (p.hasUpdate && !isInstalledPlugin(p) ? { ...p, hasUpdate: false } : p));
        if (!settings.skipUpdates) return merged;
        return {
            ...merged,
            themes: Array.isArray(merged.themes) ? merged.themes.filter((t) => !isSkipped(themeKey(t), t)) : merged.themes,
            // plugin entries are kept (Millennium expects the full list) but no longer flagged as having an update
            plugins: Array.isArray(merged.plugins) ? merged.plugins.map((p) => (p.hasUpdate && isSkipped(pluginKey(p), p) ? { ...p, hasUpdate: false } : p)) : merged.plugins,
        };
    }
    let lastUpdateRow = null; // a rendered Millennium update row, to find the provider that must re-read the list
    function refreshUpdateList() {
        if (!installUpdateFilter() || rawUpdates === undefined) return;
        window.PLUGIN_LIST.core.updates = rawUpdates;
        resyncUpdateProvider(lastUpdateRow);
        updateListeners.forEach((l) => l());
    }

    // returns true once the filter is in place (Millennium's "core" entry may not exist yet when this plugin starts)
    function installUpdateFilter() {
        const core = window.PLUGIN_LIST.core;
        if (!core) return false;
        if (core.__leUpdateFilter) return true;
        core.__leUpdateFilter = true;
        rawUpdates = core.updates;
        let filtered = filterUpdates(rawUpdates);
        Object.defineProperty(core, "updates", {
            configurable: true, enumerable: true,
            get() { return filtered; },
            set(value) {
                const fresh = value !== rawUpdates;
                rawUpdates = value;
                filtered = filterUpdates(value);
                // Millennium checked for updates (at startup, or its Check for Updates button): check GitHub installs too
                if (fresh) refreshInstalled();
                if (fresh && settings.githubAutoCheck) ghCheck(true, true).catch(() => {});
            },
        });
        refreshInstalled();
        return true;
    }

    // work out which theme / plugin an update row is about, using the row's own data
    function identifyUpdate(update) {
        const g = ghItemOf(update);
        if (g) return { key: g.kind === "theme" ? themeKey({ native: g.folder }) : "plugin:" + g.folder, commit: g.latest, date: g.published || "", name: g.name || g.folder };
        if (update.native) return { key: themeKey(update), commit: update.commit, date: update.date, name: update.name };
        const plugins = (rawUpdates && Array.isArray(rawUpdates.plugins)) ? rawUpdates.plugins : [];
        const match = plugins.find((p) => p.commit && p.commit === update.commit)
            || plugins.find((p) => update.pluginDirectory && p.pluginDirectory === update.pluginDirectory);
        const directory = (match && match.pluginDirectory) || update.pluginDirectory;
        return directory ? { key: "plugin:" + directory, commit: (match && match.commit) || update.commit, date: update.date, name: update.name } : null;
    }

    // Millennium keeps the update list in a provider component above the page; ask it to re-read core.updates
    function resyncFromFiber(startFiber) {
        for (let fiber = startFiber; fiber; fiber = fiber.return) {
            const node = fiber.stateNode;
            if (node && typeof node.syncFromOpState === "function") { node.syncFromOpState(); return; }
        }
    }
    function resyncUpdateProvider(rowInstance) { resyncFromFiber(rowInstance && rowInstance._reactInternals); }
    function resyncFromElement(el) {
        const key = el && Object.keys(el).find((k) => k.startsWith("__reactFiber"));
        if (key) resyncFromFiber(el[key]);
    }

    // store a new skip list and re-run the filter over the last raw update check
    function setSkipped(next, rowInstance) {
        skipped = next;
        writeSkipped(next);
        refilterUpdates(rowInstance);
    }

    function refilterUpdates(rowInstance) {
        if (installUpdateFilter() && rawUpdates !== undefined) window.PLUGIN_LIST.core.updates = rawUpdates;
        resyncUpdateProvider(rowInstance);
        updateListeners.forEach((l) => l());
    }

    function skipUpdate(update, rowInstance) {
        if (!installUpdateFilter()) return;
        const id = identifyUpdate(update);
        if (!id) { console.warn(LOG, "could not identify update to skip", update); return; }
        setSkipped({ ...skipped, [id.key]: { commit: id.commit, date: id.date, name: id.name } }, rowInstance);
    }

    const clearSkippedUpdates = () => setSkipped({});

    const SKIP_ICON = "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zM4 12c0-4.42 3.58-8 8-8 1.85 0 3.55.63 4.9 1.69L5.69 16.9A7.902 7.902 0 0 1 4 12zm8 8c-1.85 0-3.55-.63-4.9-1.69L18.31 7.1A7.902 7.902 0 0 1 20 12c0 4.42-3.58 8-8 8z";

    // Millennium's update row (class Ao) ends with a collapse arrow; swap it for a "Skip update" button. The class is
    // internal, so it is found through the React fiber of a rendered row, then its renderChildren is wrapped.
    let updateRowPatched = false;
    function patchUpdateRow(doc) {
        if (updateRowPatched) return false;
        const row = doc.querySelector(".MillenniumUpdates_Field");
        const fiberKey = row && Object.keys(row).find((k) => k.startsWith("__reactFiber"));
        if (!fiberKey) return false;
        for (let fiber = row[fiberKey]; fiber; fiber = fiber.return) {
            const type = fiber.type;
            if (type && type.prototype && type.prototype.renderChildren && type.prototype.showInteractables) {
                const original = type.prototype.renderChildren;
                type.prototype.renderChildren = function () {
                    const el = original.call(this);
                    const kids = el && el.props && el.props.children;
                    if (!settings.skipUpdates || !Array.isArray(kids) || kids.length !== 2) return el;
                    return React.cloneElement(el, {
                        children: [kids[0], h(IconButton, {
                            key: "le-skip", title: "Skip update", disabled: this.props.disabled, onClick: () => skipUpdate(this.props.update, this),
                        }, pathIcon(SKIP_ICON))],
                    });
                };
                // GitHub entries: our own Update button action and busy state instead of Millennium's updater
                const originalShow = type.prototype.showInteractables;
                type.prototype.showInteractables = function () {
                    lastUpdateRow = this;
                    const item = ghItemOf(this.props.update);
                    if (!item) return originalShow.call(this);
                    const saved = this.props;
                    const busy = !!gh.updating[ghKey(item)];
                    this.props = { ...saved, isUpdating: busy, statusText: busy ? "Updating..." : undefined, onUpdateClick: () => ghUpdate(item, false), downloadSize: 0, toolTipText: item.name || item.folder };
                    try { return originalShow.call(this); } finally { this.props = saved; }
                };
                updateRowPatched = true;
                return true;
            }
        }
        return false;
    }

    // ---- blocked (skipped) updates view ----
    // skipped updates that Millennium's last check still reports, with what the Updates page needs to show them
    function blockedItems() {
        const extra = githubEntries();
        const base = rawUpdates || {};
        const raw = { themes: [...(Array.isArray(base.themes) ? base.themes : []), ...extra.themes], plugins: [...(Array.isArray(base.plugins) ? base.plugins : []), ...extra.plugins] };
        const out = [];
        for (const t of Array.isArray(raw.themes) ? raw.themes : []) {
            if (isInstalledTheme(t) && isSkipped(themeKey(t), t)) out.push({ key: themeKey(t), kind: "Themes", name: t.name || t.native, date: t.date, message: t.message });
        }
        for (const p of Array.isArray(raw.plugins) ? raw.plugins : []) {
            if (!p.hasUpdate || !isInstalledPlugin(p) || !isSkipped(pluginKey(p), p)) continue;
            const entry = skipped[pluginKey(p)] || {};
            out.push({ key: pluginKey(p), kind: "Plugins", name: entry.name || (p.pluginInfo && (p.pluginInfo.common_name || p.pluginInfo.name)) || p.pluginDirectory, date: entry.date, message: p.commitMessage });
        }
        return out;
    }

    function unblockUpdate(key) {
        const { [key]: _removed, ...rest } = skipped;
        setSkipped(rest);
    }

    const blockedViewListeners = new Set(); // asked to switch the Updates page to the blocked list

    // same row markup/classes as Millennium's update rows, so the page looks like the usual one, with an Unblock button
    function BlockedUpdatesPage({ onBack }) {
        useRerender(updateListeners);
        const items = blockedItems();
        React.useEffect(() => { if (!items.length) onBack(); });
        const firstLine = (text) => String(text).split("\n").find((l) => l.trim()) || "";
        return h("div", null,
            h(BackButton, { onClick: onBack }),
            ["Themes", "Plugins"].filter((kind) => items.some((i) => i.kind === kind)).map((kind) => h("div", { key: kind },
                h(API.DialogControlsSectionHeader, null, kind),
                items.filter((i) => i.kind === kind).map((item) => h(API.Field, {
                    key: item.key, className: "MillenniumUpdates_Field", label: item.name,
                    description: h("div", { className: "MillenniumUpdates_Description" },
                        h("div", null, h("b", null, "Released:"), " ", item.date || "unknown"),
                        item.message && h("div", null, h("b", null, "Patch Notes:"), " ", firstLine(item.message))),
                }, h(API.DialogButton, {
                    className: "MillenniumButton", style: { width: "auto", padding: "0 20px", minHeight: "34px" },
                    onClick: () => unblockUpdate(item.key),
                }, "Unblock"))))));
    }

    // When Millennium's Updates page says "No updates" but updates are blocked, put a "See Blocked Updates" button next
    // to its "Check for Updates" button (a copy of it, so it looks the same).
    const BLOCKED_BUTTON_CLASS = "le-blocked-button";
    function injectBlockedButton(doc) {
        const existing = doc.querySelector("." + BLOCKED_BUTTON_CLASS);
        const check = [...doc.querySelectorAll("button, [role=button]")]
            .find((b) => !b.classList.contains(BLOCKED_BUTTON_CLASS) && /check for updates/i.test(b.textContent.trim()));
        const wanted = settings.skipUpdates && countUpdates() === 0 && blockedItems().length > 0;
        if (!wanted || !check) { if (existing) existing.remove(); return; }
        if (existing && existing.previousElementSibling === check) return;
        if (existing) existing.remove();
        const button = check.cloneNode(true);
        button.classList.add(BLOCKED_BUTTON_CLASS);
        const walker = doc.createTreeWalker(button, 4 /* NodeFilter.SHOW_TEXT */);
        let labelNode = walker.nextNode();
        while (labelNode && !labelNode.nodeValue.trim()) labelNode = walker.nextNode();
        if (labelNode) labelNode.nodeValue = "See Blocked Updates"; else button.textContent = "See Blocked Updates";
        button.addEventListener("click", () => blockedViewListeners.forEach((l) => l()));
        check.after(button);
    }

    // remounts Millennium's Updates page whenever the skip list changes, so it re-reads the filtered updates;
    // can also swap the page for the list of blocked updates
    // GitHub installs that have a newer release and are not skipped
    const ghKeyOf = (it) => (it.kind === "theme" ? themeKey({ native: it.folder }) : "plugin:" + it.folder);
    const ghVisible = () => gh.items.filter((it) => hasUpdate(it) && !isSkipped(ghKeyOf(it), { commit: it.latest, date: it.published }));

    // GitHub updates get their own rows, buttons and updater. Millennium's list only holds an invisible stand-in for each one
    // (so its notice and counts include them), which is hidden here; nothing for them is ever sent to Millennium's updater.
    function GithubUpdatesSection() {
        useRerender(ghListeners);
        useRerender(updateListeners);
        const items = ghVisible();
        if (!items.length) return null;
        const firstLine = (text) => String(text).split("\n").find((l) => l.trim()) || "";
        return h("div", { className: "le-gh-section" }, [["theme", "Themes"], ["plugin", "Plugins"]].filter(([kind]) => items.some((i) => i.kind === kind)).map(([kind, title]) =>
            h("div", { key: kind, className: "DialogControlsSection", "data-le-kind": title },
            h("div", { className: "SettingsDialogSubHeader" }, title),
            items.filter((i) => i.kind === kind).map((item) => {
                const busy = !!gh.updating[ghKey(item)];
                return h(API.Field, {
                    key: ghKey(item), className: "MillenniumUpdates_Field le-gh-row", label: item.name || item.folder,
                    description: h("div", { className: "MillenniumUpdates_Description" },
                        h("div", null, h("b", null, "Released:"), " ", item.published || "unknown"),
                        h("div", null, h("b", null, "Patch Notes:"), " ", firstLine(ghMessage(item)))),
                },
                    h(API.DialogButton, {
                        className: "MillenniumButton MillenniumIconButton MillenniumIconButtonWithText", style: { minHeight: "34px" }, disabled: busy,
                        onClick: () => ghUpdate(item, false),
                    }, busy ? null : h("svg", { viewBox: "0 0 24 24", width: 18, height: 18, fill: "currentColor" }, h("path", { d: "M12 .3a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.8 1.3 3.5 1 0-.8.4-1.3.7-1.6-2.7-.3-5.5-1.3-5.5-5.9 0-1.3.5-2.4 1.2-3.2 0-.4-.5-1.6.2-3.2 0 0 1-.3 3.3 1.2a11.500 11.500 0 0 1 6 0c2.300-1.500 3.300-1.200 3.300-1.200.7 1.600.2 2.800.1 3.200.8.800 1.200 1.900 1.200 3.200 0 4.600-2.800 5.600-5.500 5.900.4.400.8 1.100.8 2.200v3.300c0 .3.2.7.8.6A12 12 0 0 0 12 .3" })), busy ? "Updating..." : "Download"),
                    settings.skipUpdates && h(IconButton, { key: "le-skip", title: "Skip update", disabled: busy, onClick: () => {
                        setSkipped({ ...skipped, [ghKeyOf(item)]: { commit: item.latest, date: item.published || "", name: item.name || item.folder } });
                    } }, pathIcon(SKIP_ICON)));
            }))));
    }

    // "See Blocked Updates" at the far right of the page title. With updates listed, Millennium's page has no "Check for Updates"
    // button to put it next to (that case is handled by injectBlockedButton).
    function BlockedUpdatesButton() {
        useRerender(updateListeners);
        const count = settings.skipUpdates && countUpdates() > 0 ? blockedItems().length : 0;
        if (!count) return null;
        return h(API.DialogButton, { className: "MillenniumButton", style: { width: "auto", padding: "0 20px", minHeight: "34px", fontSize: "14px", fontWeight: "normal" },
            onClick: () => blockedViewListeners.forEach((l) => l()) }, "See Blocked Updates (" + count + ")");
    }

    function UpdatesHost({ content, version }) {
        const [showBlocked, setShowBlocked] = React.useState(false);
        const [mount, setMount] = React.useState(null);
        const [slot, setSlot] = React.useState(null);
        const hostRef = React.useRef(null);
        const blockedRef = React.useRef(false);
        blockedRef.current = showBlocked;
        // hide Millennium's stand-in rows for GitHub updates (they are recognised by their message), and any heading left empty
        React.useEffect(() => {
            const hide = () => {
                const root = hostRef.current;
                const doc = root && root.ownerDocument;
                if (!doc) return;
                // our section lives inside the page's scrolling body, after Millennium's own sections
                const body = blockedRef.current ? null : (root.querySelector(".DialogBody") || root.firstElementChild);
                if (body && !body.querySelector(":scope > .le-gh-mount")) {
                    const el = doc.createElement("div");
                    el.className = "le-gh-mount";
                    body.appendChild(el);
                    setMount(el);
                }
                const header = root.closest("[role=tabpanel]") && root.closest("[role=tabpanel]").querySelector(".DialogHeader");
                if (header && !header.querySelector(":scope > .le-blocked-slot")) {
                    const el = doc.createElement("div");
                    el.className = "le-blocked-slot";
                    el.style.cssText = "margin:-8px 24px -8px auto;display:flex;align-items:center;";
                    header.style.display = "flex";
                    header.style.alignItems = "center";
                    header.appendChild(el);
                    setSlot(el);
                }
                // the blocked list shows these same rows on purpose: only hide stand-ins on the real Updates page
                // right edge of the button = right edge of the update cards (the page's scrollbar changes the header's width)
                const slotEl = header && header.querySelector(":scope > .le-blocked-slot");
                const card = [...root.querySelectorAll(".MillenniumUpdates_Field")].find((c) => c.getBoundingClientRect().width > 0);
                if (slotEl && card) {
                    const gap = Math.max(0, Math.round(header.getBoundingClientRect().right - card.getBoundingClientRect().right));
                    if (slotEl.style.marginRight !== gap + "px") slotEl.style.marginRight = gap + "px";
                }
                const texts = blockedRef.current ? [] : gh.items.filter(hasUpdate).map(ghMessage);
                for (const row of doc.querySelectorAll(".MillenniumUpdates_Field:not(.le-gh-row)")) {
                    const mine = texts.some((t) => row.textContent.includes(t));
                    if (mine && row.style.display !== "none") row.style.display = "none";
                    else if (!mine && row.style.display === "none") row.style.display = "";
                }
                // a heading ("Themes") whose rows are all hidden stand-ins would be left empty: hide the whole group
                for (const sec of doc.querySelectorAll(".DialogControlsSection")) {
                    if (sec.closest(".le-gh-section")) continue;
                    const rows = [...sec.querySelectorAll(".MillenniumUpdates_Field")];
                    const empty = rows.length > 0 && rows.every((row) => row.style.display === "none");
                    if (empty && sec.style.display !== "none") sec.style.display = "none";
                    else if (!empty && sec.style.display === "none") sec.style.display = "";
                }
                // our GitHub group under a heading Millennium already shows ("Themes") drops its own heading, so the two read as one section
                for (const group of doc.querySelectorAll(".le-gh-section > [data-le-kind]")) {
                    const title = group.getAttribute("data-le-kind");
                    const shown = [...doc.querySelectorAll(".DialogControlsSection")].some((sec) => !sec.closest(".le-gh-section") && sec.style.display !== "none"
                        && sec.querySelector(".SettingsDialogSubHeader") && sec.querySelector(".SettingsDialogSubHeader").textContent.trim() === title);
                    const head = group.querySelector(":scope > .SettingsDialogSubHeader");
                    if (head && (head.style.display === "none") !== shown) head.style.display = shown ? "none" : "";
                    group.style.marginTop = shown ? "0" : "";
                }
            };
            hide();
            const timer = setInterval(hide, 150);
            return () => {
                clearInterval(timer);
                const header = hostRef.current && hostRef.current.closest("[role=tabpanel]") && hostRef.current.closest("[role=tabpanel]").querySelector(".DialogHeader");
                if (header) { const old = header.querySelector(":scope > .le-blocked-slot"); if (old) old.remove(); header.style.display = ""; header.style.alignItems = ""; }
            };
        }, []);
        // whenever the update list changes (skip, unblock, a GitHub update finishing) Millennium's page must re-read it, or it keeps
        // showing stale rows (hidden stand-ins, so a blank page)
        React.useEffect(() => {
            const listener = () => resyncFromElement(hostRef.current);
            updateListeners.add(listener);
            return () => { updateListeners.delete(listener); };
        }, []);
        React.useEffect(() => {
            const listener = () => setShowBlocked(true);
            blockedViewListeners.add(listener);
            refreshInstalled();
            return () => { blockedViewListeners.delete(listener); };
        }, []);
        React.useEffect(() => {
            const timer = setInterval(refreshInstalled, 3000);
            return () => clearInterval(timer);
        }, []);
        // leaving the blocked list: make Millennium's update provider re-read core.updates first (unblocked ones are back)
        const leaveBlocked = () => { resyncFromElement(hostRef.current); setShowBlocked(false); };
        if (showBlocked) return h("div", { ref: hostRef, style: { display: "contents" } }, settingsBody(h(BlockedUpdatesPage, { onBack: leaveBlocked })));
        return h("div", { ref: hostRef, style: { display: "contents" } },
            React.cloneElement(content, { key: "updates-" + version }),
            mount && mount.isConnected && ReactDOM.createPortal(h(GithubUpdatesSection, null), mount),
            slot && slot.isConnected && ReactDOM.createPortal(h(BlockedUpdatesButton, null), slot));
    }

    // ---------- the Millennium popout window ----------

    // Millennium's bundle resolves a few of Steam's class names to `undefined` outside its own route (SettingsModal,
    // SettingsDialogBodyFade); they are plain class names, so set them by hand to match Steam's Settings window.
    const FADE = "SettingsDialogBodyFade";
    const withFade = (el) => (el && el.props && !String(el.props.className || "").includes(FADE)
        ? React.cloneElement(el, { className: (el.props.className && el.props.className !== "undefined" ? el.props.className + " " : "") + FADE })
        : el);
    const settingsBody = (child) => h(API.DialogBody, { className: FADE }, child);

    // The window's page header ("Plugins", "Themes") is rendered by Millennium's sidebar; while one of our settings views
    // is open it is replaced in place by "<name> Settings" and put back afterwards (only if it still says what we set,
    // so a page change in between is never overwritten).
    function useHeaderOverride(ref) {
        const state = React.useRef({ header: null, original: null, applied: null });
        const restore = () => {
            const st = state.current;
            if (st.header && st.header.firstChild && st.header.firstChild.nodeValue === st.applied) st.header.firstChild.nodeValue = st.original;
            state.current = { header: null, original: null, applied: null };
        };
        const set = (text) => {
            const column = ref.current && ref.current.closest("[role=tabpanel], .PagedSettingDialog_ContentColumn");
            const header = column && column.querySelector(".DialogHeader");
            if (!header || !header.firstChild) return;
            const st = state.current;
            if (st.header !== header) { restore(); state.current = { header, original: header.firstChild.nodeValue, applied: null }; }
            state.current.applied = text;
            header.firstChild.nodeValue = text;
        };
        React.useEffect(() => restore, []);
        return { set, clear: restore };
    }

    // Millennium's Plugins / Themes page, with a "configure" button per row that opens that row's settings in place
    // (`swap` puts our action buttons on the rows, `Page` is the settings page opened by the cog)
    // "Load from archive" on the Plugins / Themes page: a copy of Millennium's last button in its button row (the others are
    // made smaller by the style below), placed on the right. The archive (.zip, .7z, .rar, .tar.gz, ...) is read here, sent
    // to this plugin's backend in chunks (a big plugin does not fit in one call) and unpacked there.
    const ARCHIVE_TYPES = ".zip,.7z,.rar,.tar,.gz,.tgz,.bz2,.tbz2,.xz,.txz";
    const CHUNK = 512 * 1024; // characters of base64 per backend call
    async function uploadArchive(file, onProgress) {
        const data = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(file);
        });
        const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
        for (let n = 0; n === 0 || n * CHUNK < data.length; n++) {
            const reply = JSON.parse(await window.Millennium.callServerMethod(pluginName, "UploadChunk", { payload: JSON.stringify({ id, index: n, chunk: data.slice(n * CHUNK, (n + 1) * CHUNK) }) }));
            if (!reply.success) throw new Error(reply.error);
            onProgress(Math.min(1, ((n + 1) * CHUNK) / data.length));
        }
        return id;
    }

    const ZIP_STYLE = ".MillenniumButtonsSection[data-le-zip] .MillenniumButton{flex:0 0 auto;padding:5px 12px;font-size:12px}" +
        ".MillenniumButtonsSection[data-le-zip] .le-gh-button{margin-left:auto}";

    function addZipButton(body, kind, onInstalled, onGithub) {
        const section = body.querySelector(".MillenniumButtonsSection");
        if (!section || section.querySelector(".le-zip-button")) return;
        const doc = body.ownerDocument;
        if (!doc.getElementById("le-zip-style")) {
            const style = doc.createElement("style");
            style.id = "le-zip-style";
            style.textContent = ZIP_STYLE;
            doc.head.append(style);
        }
        const base = section.lastElementChild;
        const githubButton = base.cloneNode(true);
        githubButton.removeAttribute("data-button-type");
        githubButton.classList.add("le-gh-button");
        const githubSvg = githubButton.querySelector("svg");
        githubSvg.setAttribute("viewBox", "0 0 24 24");
        githubSvg.innerHTML = '<path fill="currentColor" stroke="none" d="' + SVG.download + '"/>';
        setLabel(githubSvg.parentNode, "Install from GitHub", false);
        githubButton.addEventListener("click", onGithub);
        const button = base.cloneNode(true);
        button.removeAttribute("data-button-type");
        button.classList.add("le-zip-button");
        const svg = button.querySelector("svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.innerHTML = '<path fill="currentColor" stroke="none" d="' + SVG.upload + '"/>';
        const label = "Load from archive";
        setLabel(svg.parentNode, label, false);
        const notify = (ok, body) => {
            setLabel(svg.parentNode, label, false);
            API.toaster.toast({
                title: ok ? "Installed" : "Install failed", body, duration: 5000, critical: !ok,
                logo: h(ok ? API.IconsModule.Download : API.IconsModule.ExclamationPoint, null),
            });
        };
        const input = doc.createElement("input");
        input.type = "file";
        input.accept = ARCHIVE_TYPES;
        input.addEventListener("change", () => {
            const archive = input.files[0];
            input.value = "";
            if (!archive) return;
            setLabel(svg.parentNode, "Uploading...", false);
            (async () => {
                try {
                    const id = await uploadArchive(archive, (done) => setLabel(svg.parentNode, "Uploading " + Math.round(done * 100) + "%", false));
                    setLabel(svg.parentNode, "Installing...", false);
                    const result = JSON.parse(await window.Millennium.callServerMethod(pluginName, kind === "theme" ? "InstallThemeArchive" : "InstallPluginArchive", { upload_id: id }));
                    notify(result.success, result.success ? (result.replaced ? "Replaced " : "Installed ") + result.name : result.error);
                    if (result.success) onInstalled();
                } catch (e) {
                    console.warn(LOG, e);
                    notify(false, "Something went wrong while installing.");
                }
            })();
        });
        button.addEventListener("click", () => input.click());
        section.setAttribute("data-le-zip", "");
        section.append(githubButton, button);
    }

    // Search box and filter chips above a Plugins / Themes list. Rows are Millennium's own, so they are filtered in the
    // DOM: `rows` selects them, each is matched by its text (name, description, author) and its data-le-tags.
    function FilterBar({ rows, chips, zip, onInstalled }) {
        const [query, setQuery] = React.useState("");
        const [chip, setChip] = React.useState("all");
        const [shown, setShown] = React.useState(null);
        const [githubOpen, setGithubOpen] = React.useState(false);
        const [githubUrl, setGithubUrl] = React.useState("");
        const [githubBusy, setGithubBusy] = React.useState(false);
        const [githubNote, setGithubNote] = React.useState("");
        const ref = React.useRef(null);
        const installFromGithub = async () => {
            setGithubBusy(true);
            setGithubNote("");
            try {
                const result = await ghInstall(githubUrl);
                if (result.success) { setGithubUrl(""); setGithubOpen(false); onInstalled(); }
                else setGithubNote(result.error || "Install failed.");
            } catch (e) {
                console.warn(LOG, e);
                setGithubNote("Something went wrong while installing.");
            }
            setGithubBusy(false);
        };
        React.useEffect(() => {
            const body = ref.current && ref.current.parentNode;
            if (!body) return;
            const words = query.toLowerCase().split(/\s+/).filter(Boolean);
            const apply = () => {
                if (zip) addZipButton(body, zip, onInstalled, () => setGithubOpen((open) => !open));
                let count = 0, total = 0;
                body.querySelectorAll(rows).forEach((row) => {
                    total++;
                    const text = row.textContent.toLowerCase();
                    const tags = (row.getAttribute("data-le-tags") || "").split(" ");
                    if (words.every((w) => text.includes(w)) && (chip === "all" || tags.includes(chip))) { showEl(row, "leFiltered"); count++; }
                    else hideEl(row, "leFiltered");
                });
                setShown(total && !count ? 0 : null);
            };
            apply();
            const observer = new MutationObserver(apply); // rows are re-created when the list reloads
            observer.observe(body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-le-tags"] }); // tags change when a row is pinned
            return () => observer.disconnect();
        }, [query, chip]);
        const chipStyle = (on) => ({ padding: "4px 12px", borderRadius: "14px", cursor: "pointer", fontSize: "12px", color: "inherit",
            border: "1px solid rgba(255,255,255,0.18)", background: on ? "rgba(255,255,255,0.18)" : "transparent" });
        return h("div", { ref, style: { display: "flex", flexDirection: "column", gap: "10px", marginBottom: "14px" } },
            githubOpen && h("div", { style: { display: "flex", flexDirection: "column", gap: "6px" } },
                h("div", { style: { display: "flex", gap: "8px" } },
                    h("input", {
                        className: "DialogInput DialogTextInputBase", type: "text", autoFocus: true, value: githubUrl, disabled: githubBusy,
                        placeholder: "https://github.com/owner/repo  (or a .../releases/tag/... link)", style: { flex: 1, boxSizing: "border-box" },
                        onChange: (e) => setGithubUrl(e.target.value),
                        onKeyDown: (e) => { if (e.key === "Enter" && githubUrl.trim() && !githubBusy) installFromGithub(); },
                    }),
                    h(API.DialogButton, { className: "MillenniumButton", style: { width: "auto", padding: "0 20px", minHeight: "34px" }, disabled: githubBusy || !githubUrl.trim(), onClick: installFromGithub }, githubBusy ? "Installing..." : "Install"),
                    h(API.DialogButton, { className: "MillenniumButton", style: { width: "auto", padding: "0 20px", minHeight: "34px" }, disabled: githubBusy, onClick: () => setGithubOpen(false) }, "Cancel")),
                githubNote && h("div", { style: { fontSize: "12px", color: "#ff7a7a" } }, githubNote)),
            h("input", { className: "DialogInput DialogTextInputBase", type: "text", placeholder: "Search", value: query, onChange: (e) => setQuery(e.target.value), style: { width: "100%", boxSizing: "border-box" } }),
            h("div", { style: { display: "flex", gap: "8px", flexWrap: "wrap" } },
                chips.map(([key, label]) => h("div", { key, role: "button", style: chipStyle(chip === key), onClick: () => setChip(key) }, label))),
            shown === 0 && h("div", { style: { opacity: 0.6, fontSize: "13px" } }, "Nothing matches."));
    }

    function ActionsHost({ content, swap, Page, defaultTitle, rows, chips, zip }) {
        const [selected, setSelected] = React.useState(null);
        const [reloads, setReloads] = React.useState(0); // bumped to re-mount the list after installing a plugin
        const ref = React.useRef(null);
        const header = useHeaderOverride(ref);
        if (selected) {
            return h("div", { ref, style: { display: "contents" } }, settingsBody(h(Page, {
                key: selected, initial: selected,
                onTitle: (title) => { if (title !== defaultTitle) header.set(title); },
                onExit: () => { header.clear(); setSelected(null); },
            })));
        }
        const swapped = swap(content, setSelected);
        return swapped === content ? swapped : React.cloneElement(swapped, null,
            h(FilterBar, { key: "le-filter", rows, chips, zip, onInstalled: () => setReloads((n) => n + 1) }),
            React.cloneElement(swapped.props.children, { key: "list" + reloads }));
    }

    // number of pending updates (themes + plugins + Millennium itself), as Millennium's updater last reported them
    function countUpdates() {
        const core = window.PLUGIN_LIST.core || {};
        const { themes, plugins } = core.updates || {};
        return (Array.isArray(themes) ? themes.length : 0)
            + (Array.isArray(plugins) ? plugins.filter((p) => p && p.hasUpdate).length : 0)
            + (core.millenniumUpdates && core.millenniumUpdates.hasUpdate ? 1 : 0);
    }

    function MillenniumWindow() {
        const tree = callMillenniumRoute();
        const [updateCount, setUpdateCount] = React.useState(countUpdates);
        const [updatesVersion, setUpdatesVersion] = React.useState(0);
        const wrapperRef = React.useRef(null);
        const titlesRef = React.useRef({});
        const windowDoc = () => wrapperRef.current && wrapperRef.current.ownerDocument;
        React.useEffect(() => {
            const timer = setInterval(() => setUpdateCount(countUpdates()), 2000);
            const onSkipped = () => { setUpdateCount(countUpdates()); setUpdatesVersion((v) => v + 1); };
            updateListeners.add(onSkipped);
            settingListeners.add(onSkipped); // a changed setting re-renders the window
            // the update row class only becomes reachable once a row has rendered; then re-mount the page to pick it up
            const patchTimer = setInterval(() => {
                const doc = windowDoc();
                if (doc && patchUpdateRow(doc)) { clearInterval(patchTimer); setUpdatesVersion((v) => v + 1); }
            }, 250);
            const blockedTimer = setInterval(() => { const doc = windowDoc(); if (doc) injectBlockedButton(doc); }, 500);
            // select the page asked for by openMillenniumWindow(page) once its sidebar entry exists
            let tries = 0;
            const pageTimer = setInterval(() => {
                const name = pendingPage;
                if (!name || ++tries > 40) { clearInterval(pageTimer); pendingPage = null; return; }
                const doc = windowDoc();
                const title = titlesRef.current[name];
                if (!doc || !title) return;
                const item = [...doc.querySelectorAll("[role=tablist] > [role=tab]")].find((i) => i.textContent.trim() === title);
                if (item) { item.click(); clearInterval(pageTimer); pendingPage = null; }
            }, 150);
            return () => { clearInterval(timer); clearInterval(patchTimer); clearInterval(pageTimer); clearInterval(blockedTimer); updateListeners.delete(onSkipped); settingListeners.delete(onSkipped); };
        }, []);
        const nav = tree && findElement(tree, (p) => p.pages);
        if (!nav) return h("div", { style: { padding: "24px" } }, "Millennium's settings are unavailable.");

        const byName = {};
        for (const p of nav.props.pages) if (typeof p !== "string" && p.route) byName[lastSegment(p.route)] = p;

        titlesRef.current = Object.fromEntries(MILLENNIUM_ORDER.map((n) => [n, byName[n] && byName[n].title]));
        const pages = (settings.updatesAtBottom ? MILLENNIUM_ORDER : MILLENNIUM_ORDER_PLAIN).map((name) => byName[name]).filter(Boolean).map((p) => {
            const name = lastSegment(p.route);
            let content = withFade(p.content);
            if (name === "plugins") content = h(ActionsHost, { content, swap: withPluginActions, Page: PluginsPage, defaultTitle: "Plugin Settings",
                rows: "[data-plugin-name]", zip: "plugin", chips: [["all", "All"], ["pinned", "Pinned"], ["enabled", "Enabled"], ["disabled", "Disabled"], ["updates", "Has update"], ["configurable", "Configurable"]] });
            if (name === "themes") content = h(ActionsHost, { content, swap: withThemeActions, Page: ThemesPage, defaultTitle: "Theme Settings",
                rows: "[data-theme-name]", zip: "theme", chips: [["all", "All"], ["pinned", "Pinned"], ["active", "Active"], ["updates", "Has update"], ["configurable", "Configurable"]] });
            if (name === "updates") content = h(UpdatesHost, { content, version: updatesVersion });
            // no `route`: we are not inside Steam's router here
            // keyed per page, so React never carries one page's state or DOM (an open settings view, the zip button) into another
            return { ...p, route: undefined, content: React.cloneElement(content, { key: name }) };
        });

        // display:contents wrapper only carries the class the sidebar CSS (FillPopup) keys on
        return h("div", { ref: wrapperRef, className: settings.updatesAtBottom ? "le-updates-bottom" + (updateCount > 0 ? " le-has-updates" : "") : "", style: { display: "contents" } },
            withQueryClient(replaceNav(tree, React.cloneElement(nav, { pages, className: "SettingsModal MillenniumSettings" }))));
    }

    // Steam's own resizable popout window component (the one Settings uses: title bar with min/max/close, remembers
    // its size). Found by shape because export names are minified. Rendered by a global component in the main
    // window, the same way Easy SteamGrid does it; showModal is the fallback.
    const ResizablePopup = API.findModuleExport((e) => typeof e === "function" && e.toString
        && e.toString().includes(".popupHeight") && e.toString().includes(".popupWidth") && e.toString().includes(".onlyPopoutIfNeeded"));

    let popupOpen = false;
    let fallbackModal = null;
    const popupListeners = new Set();
    const setPopupOpen = (open) => { popupOpen = open; popupListeners.forEach((l) => l()); };

    // makes the sidebar layout fill the popout (same fix Easy SteamGrid applies)
    function FillPopup({ children }) {
        const ref = React.useRef(null);
        React.useEffect(() => {
            const doc = ref.current && ref.current.ownerDocument;
            if (!doc || doc.getElementById("le-fill-css")) return;
            const style = doc.createElement("style");
            style.id = "le-fill-css";
            style.textContent = `
                .le-fill .SettingsModal { height: 100% !important; }
                .le-fill .PageListColumn, .le-fill .DialogContentTransition, .le-fill .DialogContent, .le-fill .DialogContent_InnerWidth {
                    height: auto !important; flex: 1 1 auto !important; min-height: 0 !important;
                }
                .le-fill .DialogContent_InnerWidth { display: flex !important; flex-direction: column !important; }
                /* sidebar fills the column so the Updates entry (the last one) can sit at the bottom */
                .le-fill .PageListColumn { display: flex !important; flex-direction: column !important; }
                .le-fill [role=tablist] { flex: 1 1 auto !important; display: flex !important; flex-direction: column !important; min-height: 0; }
                /* hover: Steam's own hover is a light fill with dark text; here it is a soft tint of the theme's own item text color */
                .le-fill [role=tablist] > [role=tab] { transition: background-color 0.15s; }
                /* theme option sliders: Steam's 24px handle is oversized next to a thin track */
                .le-fill .le-slider-row .SliderControl { --slider-handle-width: 16px; height: 16px; }
                .le-fill .le-slider-row .SliderHandle { width: 16px !important; height: 16px !important; }
                .le-fill [role=tablist] > [role=tab]:not([aria-selected=true]):hover {
                    background-color: color-mix(in srgb, var(--le-item-color, currentColor) 14%, transparent) !important;
                    color: var(--le-item-color, inherit) !important;
                }
                .le-fill [role=tablist] > [role=tab]:not([aria-selected=true]):hover * { color: var(--le-item-color, inherit) !important; }
                /* the Updates entry: a standalone rounded button at the bottom, slightly narrower than the column */
                .le-updates-bottom [role=tablist] { padding-bottom: 14px !important; }
                .le-updates-bottom [role=tablist] > [role=tab]:last-of-type {
                    margin: auto 14px 0 14px; border-radius: 10px; box-sizing: border-box;
                    border: 1px solid rgba(255, 255, 255, 0.14);
                    background-image: linear-gradient(rgba(255, 255, 255, 0.05), rgba(255, 255, 255, 0.05));
                }
                /* the glow only runs while updates are pending */
                .le-has-updates [role=tablist] > [role=tab]:last-of-type {
                    animation: le-update-glow 3.4s ease-in-out infinite;
                }
                @keyframes le-update-glow {
                    0%, 100% { box-shadow: 0 0 0 0 rgba(125, 195, 255, 0); border-color: rgba(255, 255, 255, 0.12); }
                    50% { box-shadow: 0 0 16px 2px rgba(125, 195, 255, 0.38); border-color: rgba(160, 210, 255, 0.55); }
                }
            `;
            doc.head.appendChild(style);
        }, []);
        // the text color the theme gives a normal (not selected) sidebar entry, which the hover tint above is made from
        React.useEffect(() => {
            const sync = () => {
                const root = ref.current;
                const item = root && [...root.querySelectorAll("[role=tablist] > [role=tab]")].find((i) => i.getAttribute("aria-selected") !== "true" && !i.matches(":hover"));
                if (item) root.style.setProperty("--le-item-color", root.ownerDocument.defaultView.getComputedStyle(item).color);
            };
            sync();
            const timer = setInterval(sync, 1500);
            return () => clearInterval(timer);
        }, []);
        return h("div", { ref, className: "le-fill", style: { height: "100%", flex: 1, minHeight: 0 } }, children);
    }

    function MillenniumPopupHost() {
        useRerender(popupListeners);
        if (!popupOpen || !ResizablePopup) return null;
        const close = () => setPopupOpen(false);
        return h(ResizablePopup, {
            modal: false, resizable: true, strTitle: "Millennium", popupWidth: 1100, popupHeight: 760,
            minWidth: 800, minHeight: 500, saveDimensionsKey: "librarian_extended_millennium", onDismiss: close,
        }, h(API.ModalPosition, null, h(FillPopup, null, h(MillenniumWindow))));
    }

    let pendingPage = null; // page to select once the window has rendered (e.g. "updates")

    function openMillenniumWindow(page) {
        pendingPage = typeof page === "string" ? page : null;
        if (ResizablePopup) {
            if (popupOpen) { setPopupOpen(false); setTimeout(() => setPopupOpen(true), 50); } else setPopupOpen(true);
            return;
        }
        try { fallbackModal && fallbackModal.Close(); } catch {}
        fallbackModal = API.showModal(h(MillenniumWindow), window.PLUGIN_LIST.core.mainWindow || window, {
            strTitle: "Millennium", popupWidth: 1100, popupHeight: 760, bHideMainWindowForPopouts: false, bForcePopOut: true,
        });
    }

    // ---------- shared UI ----------

    // One settings row: name on the left, a gear button on the right.
    // `reason` (string) marks the row as not configurable and explains why.
    function SettingsRow({ label, description, reason, onOpen, badge }) {
        const disabled = !!reason;
        return h(API.Field, {
            label: h("span", { style: { display: "inline-flex", alignItems: "center", gap: "8px" } },
                label,
                badge && h("span", {
                    style: { fontSize: "11px", padding: "1px 7px", borderRadius: "8px", background: "rgba(255,255,255,0.14)", textTransform: "uppercase", letterSpacing: "0.04em" },
                }, badge)),
            description: disabled ? reason : description,
            bottomSeparator: "standard",
            focusable: !disabled,
            style: disabled ? { opacity: 0.55 } : undefined,
        }, withTooltip(disabled ? reason : "Configure " + (typeof label === "string" ? label : ""), h(API.DialogButton, {
            disabled,
            "aria-label": "Configure",
            onClick: disabled ? undefined : onOpen,
            style: {
                width: "36px", height: "36px", minWidth: "36px", padding: 0,
                display: "flex", alignItems: "center", justifyContent: "center",
            },
        }, h(API.IconsModule.Settings, { style: { width: "18px", height: "18px" } }))));
    }

    function BackButton({ onClick }) {
        return h(API.DialogButton, {
            style: { width: "auto", marginBottom: "16px", padding: "6px 16px" },
            onClick,
        }, "← Back");
    }

    // ---------- Plugin settings page ----------

    function usePluginRows() {
        const [rows, setRows] = React.useState(null);
        React.useEffect(() => {
            let alive = true;
            (async () => {
                let found = [];
                try { found = asList(await core("Core_FindAllPlugins")()); } catch (e) { console.warn(LOG, e); }
                const panels = window.MILLENNIUM_SIDEBAR_NAVIGATION_PANELS || {};
                const list = found
                    .filter((p) => p.data.name !== "core")
                    .map((p) => ({ name: p.data.name, title: p.data.common_name || p.data.name, enabled: p.enabled, panel: panels[p.data.name] }));
                // panels registered by something Millennium doesn't list as a plugin (e.g. star plugins),
                // skipping duplicates of an already listed plugin
                const titles = new Set(list.map((r) => String(r.title)));
                for (const [name, panel] of Object.entries(panels)) {
                    if (list.some((r) => r.name === name)) continue;
                    if (typeof panel.title === "string" && titles.has(panel.title)) continue;
                    list.push({ name, title: typeof panel.title === "string" ? panel.title : name, enabled: true, panel });
                }
                list.sort((a, b) => a.title.localeCompare(b.title));
                if (alive) setRows(list);
            })();
            return () => { alive = false; };
        }, []);
        return rows;
    }

    function PluginsPage({ onTitle, onExit, initial }) {
        const rows = usePluginRows();
        const [selected, setSelected] = React.useState(initial || null);
        const current = rows && rows.find((r) => r.name === selected);
        React.useEffect(() => { onTitle(current ? current.title + " Settings" : "Plugin Settings"); }, [selected, !!current]);

        if (!rows) return h("div", null, "Loading…");
        if (current) {
            return h("div", null,
                h(BackButton, { onClick: initial && onExit ? onExit : () => setSelected(null) }),
                h(API.ErrorBoundary, null, current.panel.content));
        }
        return h("div", null,
            onExit && h(BackButton, { onClick: onExit }),
            rows.map((r) => h(SettingsRow, {
                key: r.name,
                label: r.title,
                reason: !r.enabled ? "This plugin is disabled." : !r.panel ? "This plugin has no settings." : null,
                onOpen: () => setSelected(r.name),
            })));
    }

    // ---------- Theme settings page ----------

    // a theme is configurable if it has options or colors
    const hasConditions = (t) => (!!t.data.Conditions && Object.keys(t.data.Conditions).length > 0) || !!t.data.RootColors;

    function applySliderVariable(cssVariable, value, unit) {
        if (!cssVariable) return;
        for (const popup of window.g_PopupManager.GetPopups()) {
            const doc = popup.window.document;
            const id = `millennium-slider-${cssVariable}`;
            let style = doc.getElementById(id);
            if (!style) { style = doc.createElement("style"); style.id = id; doc.head.appendChild(style); }
            style.innerText = `:root { ${cssVariable}: ${value}${unit ?? ""}; }`;
        }
    }

    // Millennium's own theme editor uses Steam's raw slider (classes SliderControl / SliderTrack / SliderHandle) and Toggle, and
    // themes restyle exactly those, so these controls use the same ones. (SliderField and ToggleField look different and
    // are not covered by themes.)
    let sliderControl;
    function ConditionSlider({ slider, current, onLive, onDone }) {
        if (sliderControl === undefined) {
            try { sliderControl = API.findModuleExport((e) => e && e.prototype && e.prototype.hasOwnProperty("BShouldTriggerHapticOnSnap") && e.prototype.hasOwnProperty("ComputeNormalizedValueForMousePosition")) || null; }
            catch { sliderControl = null; }
        }
        const [value, setValue] = React.useState(Number(current) || slider.min || 0);
        const change = (v) => { setValue(v); onLive(v); };
        if (!sliderControl) {
            return h(API.SliderField, { value, min: slider.min, max: slider.max, step: slider.step, showValue: true, onChange: change, onChangeComplete: onDone });
        }
        // the slider takes the row's full width below the label, with its value to the right
        return h("div", { className: "le-slider-row", style: { display: "flex", alignItems: "center", gap: "14px", width: "100%" } },
            h("div", { style: { flex: 1, minWidth: 0 } },
                h(sliderControl, { min: slider.min ?? 0, max: slider.max ?? 100, step: slider.step ?? 1, value, onChange: change, onChangeComplete: onDone })),
            h("div", { className: "le-slider-value", style: { minWidth: "44px", textAlign: "right", fontSize: "14px" } }, value + (slider.unit ?? "")));
    }

    function ConditionControl({ theme, name, cond, values, setValues, onChanged }) {
        const current = values[name] ?? cond.default;
        const save = async (value) => {
            const r = await core("Core_ChangeCondition")(theme.native, value, name);
            if (r && (r.success ?? true)) {
                const store = (window.PLUGIN_LIST.core.conditionals ||= {});
                (store[theme.native] ||= {})[name] = value;
                window.PLUGIN_LIST.core.ConditionConfigHasChanged = true;
                setValues((v) => ({ ...v, [name]: value }));
                onChanged();
            }
        };

        if (cond.slider) {
            const s = cond.slider;
            return h(API.Field, {
                label: name, description: cond.description || "No description yet.", bottomSeparator: "standard",
                childrenLayout: "below", childrenContainerWidth: "max", "data-condition": name,
            }, h(ConditionSlider, {
                slider: s, current,
                onLive: (v) => { applySliderVariable(s.cssVariable, v, s.unit); setValues((x) => ({ ...x, [name]: String(v) })); },
                onDone: (v) => save(String(v)),
            }));
        }
        const keys = Object.keys(cond.values || {});
        if (keys.length && keys.every((k) => k === "yes" || k === "no")) {
            return h(API.Field, { label: name, description: cond.description || "No description yet.", bottomSeparator: "standard", "data-condition": name },
                h(API.Toggle, { value: current === "yes", onChange: (v) => save(v ? "yes" : "no") }));
        }
        return h(API.Field, { label: name, description: cond.description || "No description yet.", bottomSeparator: "standard", focusable: true, "data-condition": name },
            h(API.Dropdown, {
                contextMenuPositionOptions: { bMatchWidth: false },
                rgOptions: keys.map((k) => ({ label: k, data: k })),
                selectedOption: current,
                strDefaultLabel: current,
                onChange: (opt) => save(opt.data),
            }));
    }

    // one of the theme's colors: a colour picker with a Reset button; applied live to every window's "RootColors" style
    function ColorControl({ theme, color }) {
        const [value, setValue] = React.useState(color.hex ?? "#000000");
        const timer = React.useRef(null);
        const apply = async (hex) => {
            const applied = await core("Core_ChangeColor")(theme.native, color.color, hex, color.type);
            window.PLUGIN_LIST.core.RootColors = await core("Core_GetRootColors")();
            for (const popup of window.g_PopupManager.GetPopups()) {
                const style = popup.window.document.getElementById("RootColors");
                if (style) style.innerHTML = style.innerHTML.replace(new RegExp(`${color.color}:.*?;`, "g"), `${color.color}: ${applied};`);
            }
        };
        const change = (hex) => { setValue(hex); clearTimeout(timer.current); timer.current = setTimeout(() => apply(hex), 300); };
        return h(API.Field, { label: color.name ?? color.color, description: color.description || "No description yet.", bottomSeparator: "standard" },
            value !== color.defaultColor && h(API.DialogButton, {
                style: { width: "auto", padding: "6px 14px", marginRight: "10px" },
                onClick: () => { setValue(color.defaultColor); apply(color.defaultColor); },
            }, "Reset"),
            h("input", { type: "color", className: "MillenniumColorPicker", value, onChange: (e) => change(e.target.value) }));
    }

    function ColorsPage({ theme }) {
        const [options, setOptions] = React.useState(null);
        React.useEffect(() => { core("Core_GetThemeColorOptions")(theme.native).then((r) => setOptions(asList(r))).catch(() => setOptions([])); }, []);
        return h("div", null, (options || []).map((color, i) => h(ColorControl, { key: i, theme, color })));
    }

    // The theme's options, like Millennium's own editor: one page per `tab` (picked from a dropdown when there are
    // several), `section` headers inside a page, and a Colors page for themes with RootColors.
    function ThemeEditor({ theme }) {
        const initial = (window.PLUGIN_LIST.core.conditionals || {})[theme.native] || {};
        const [values, setValues] = React.useState({ ...initial });
        const [changed, setChanged] = React.useState(false);
        const entries = Object.entries(theme.data.Conditions || {});
        const tabbed = entries.some(([, cond]) => cond.tab);
        const pages = [];
        for (const [name, cond] of entries) {
            const title = cond.tab || (tabbed ? "Other" : "Custom Theme Settings");
            (pages.find((p) => p.title === title) || pages[pages.push({ title, conds: [] }) - 1]).conds.push([name, cond]);
        }
        if (theme.data.RootColors) pages.push({ title: "Colors", colors: true });
        const [selected, setSelected] = React.useState(pages[0] && pages[0].title);
        const page = pages.find((p) => p.title === selected) || pages[0];

        const sections = [];
        for (const [name, cond] of (page && page.conds) || []) (sections.find((s) => s.name === (cond.section || "")) || sections[sections.push({ name: cond.section || "", items: [] }) - 1]).items.push([name, cond]);

        return h("div", null,
            changed && h("div", {
                style: { display: "flex", alignItems: "center", gap: "12px", marginBottom: "16px", padding: "10px 14px", borderRadius: "6px", background: "rgba(255,255,255,0.08)" },
            },
                h("div", { style: { flex: 1 } }, "Some changes need a UI restart to fully apply."),
                h(API.DialogButton, { style: { width: "auto", padding: "6px 16px" }, onClick: () => SteamClient.Browser.RestartJSContext() }, "Restart UI")),
            pages.length > 1 && h("div", { style: { marginBottom: "16px" } }, h(API.Dropdown, {
                contextMenuPositionOptions: { bMatchWidth: true },
                rgOptions: pages.map((p) => ({ label: p.title, data: p.title })),
                selectedOption: page.title,
                strDefaultLabel: page.title,
                onChange: (opt) => setSelected(opt.data),
            })),
            page && page.colors
                ? h(ColorsPage, { key: "colors", theme })
                : sections.map((section) => h("div", { key: page.title + "/" + section.name },
                    section.name && h(API.DialogControlsSectionHeader, null, section.name),
                    section.items.map(([name, cond]) => h(ConditionControl, {
                        key: name, theme, name, cond, values, setValues, onChanged: () => setChanged(true),
                    })))));
    }

    function ThemesPage({ onTitle, onExit, initial }) {
        const [themes, setThemes] = React.useState(null);
        const [selected, setSelected] = React.useState(initial || null);
        React.useEffect(() => {
            core("Core_FindAllThemes")().then((r) => setThemes(asList(r))).catch((e) => { console.warn(LOG, e); setThemes([]); });
        }, []);
        const current = themes && themes.find((t) => t.native === selected);
        React.useEffect(() => { onTitle(current ? (current.data.name || current.native) + " Settings" : "Theme Settings"); }, [selected, !!current]);

        if (!themes) return h("div", null, "Loading…");
        if (current) {
            return h("div", null,
                h(BackButton, { onClick: initial && onExit ? onExit : () => setSelected(null) }),
                h(API.ErrorBoundary, null, h(ThemeEditor, { theme: current })));
        }
        if (!themes.length) return h("div", null, "No themes are installed.");
        const active = window.PLUGIN_LIST.core.activeTheme?.native;
        return h("div", null,
            onExit && h(BackButton, { onClick: onExit }),
            themes.map((t) => h(SettingsRow, {
                key: t.native,
                label: t.data.name || t.native,
                badge: t.native === active ? "Active" : null,
                reason: hasConditions(t) ? null : "This theme has no settings.",
                onOpen: () => setSelected(t.native),
            })));
    }

    // ---------- DOM injection into Steam's own Settings window ----------

    function inject(doc) {
        // "Steam Settings" -> "Settings" (edit the text node in place so Steam's React keeps its reference)
        // (newer Steam clients have only hashed classes: the heading is then the element just above the page list)
        const tablist = doc.querySelector("[role=tablist]");
        const heading = doc.querySelector(".PagedSettingsDialog_Title") || (tablist && tablist.previousElementSibling);
        const headingText = heading && heading.firstChild;
        if (headingText && headingText.nodeType === 3) {
            if (settings.renameSettings && /^\s*Steam Settings\s*$/i.test(headingText.nodeValue)) { heading.dataset.leOriginal = headingText.nodeValue; headingText.nodeValue = "Settings"; }
            else if (!settings.renameSettings && heading.dataset.leOriginal) { headingText.nodeValue = heading.dataset.leOriginal; delete heading.dataset.leOriginal; }
        }

        const list = doc.querySelector(".PagedSettingsDialog_PageList");
        const column = doc.querySelector(".PagedSettingDialog_ContentColumn");
        if (!list || !column || list.querySelector("." + TAB_CLASS)) return;

        let integrated = false;
        if (MILLENNIUM_INTEGRATION) {
            if (millenniumState === "idle") loadMillenniumPages();
            if (millenniumState === "idle" || millenniumState === "loading") return; // try again on the next tick
            integrated = millenniumState === "ready";
        }

        const items = [...list.querySelectorAll(":scope > .PagedSettingsDialog_PageListItem")];
        const sample = items.find((i) => !i.classList.contains("Active")) || items[0];
        const activeItem = items.find((i) => i.classList.contains("Active"));
        const sepSample = list.querySelector(":scope > .PageListSeparator");
        if (!sample || !sepSample) return;
        // every class the selected tab has that a normal tab doesn't ("Active" + Steam's hashed one)
        const activeClasses = activeItem
            ? [...activeItem.classList].filter((c) => !sample.classList.contains(c))
            : ["Active"];

        const makeTab = (label, svg) => {
            const tab = sample.cloneNode(true);
            tab.classList.remove(...activeClasses);
            tab.classList.add(TAB_CLASS);
            tab.removeAttribute("id");
            tab.removeAttribute("aria-controls");
            tab.setAttribute("aria-selected", "false");
            tab.querySelector(".PageListItem_Icon").innerHTML = svg;
            const title = tab.querySelector(".PageListItem_Title");
            title.removeAttribute("id");
            title.removeAttribute("aria-controls");
            title.setAttribute("aria-selected", "false");
            title.textContent = label;
            return tab;
        };
        const pathSvg = (d) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="${d}"/></svg>`;

        // with the Millennium integration the Settings list is left alone (the Millennium button lives in the menu bar)
        if (integrated) return;

        const sep = sepSample.cloneNode(true);
        sep.classList.add(SEP_CLASS);
        list.insertBefore(sep, list.firstChild);

        // ----- plain tabs (MILLENNIUM_INTEGRATION off, or Millennium's pages couldn't be read) -----
        const tabs = {};
        for (const def of PLAIN_TABS) {
            const tab = makeTab(def.label, pathSvg(def.svg));
            list.insertBefore(tab, sep);
            tabs[def.key] = tab;
        }

        // content panel (cloned from the real content so it inherits Steam's styling)
        let panel = null, root = null, currentKey = null, header = null, bodyClass = "";

        const markSelected = (el, on) => {
            activeClasses.forEach((c) => el.classList.toggle(c, on));
            el.setAttribute("aria-selected", String(on));
            el.querySelector(".PageListItem_Title")?.setAttribute("aria-selected", String(on));
        };

        function show(key) {
            if (currentKey === key) return;
            list.querySelectorAll(".PagedSettingsDialog_PageListItem").forEach((i) => markSelected(i, false));
            markSelected(tabs[key], true);
            currentKey = key;

            if (!panel) {
                const real = column.querySelector(".PagedSettingsDialog_PageContent:not(." + PANEL_CLASS + ")");
                if (!real) return;
                real.style.display = "none";
                panel = real.cloneNode(false);
                panel.removeAttribute("id");
                panel.style.display = "";
                panel.classList.add(PANEL_CLASS);
                const inner = real.querySelector(".DialogContent_InnerWidth").cloneNode(false);
                header = real.querySelector(".DialogHeader").cloneNode(false);
                header.removeAttribute("id");
                const host = doc.createElement("div");
                host.style.cssText = "flex:1 1 auto;min-height:0;display:flex;flex-direction:column;";
                bodyClass = real.querySelector(".DialogBody").className;
                inner.append(header, host);
                panel.appendChild(inner);
                column.appendChild(panel);
                root = ReactDOM.createRoot(host);
            }
            const setTitle = (t) => { header.textContent = t; };
            header.textContent = PLAIN_TABS.find((t) => t.key === key).label;
            const Page = key === "plugin-settings" ? PluginsPage : ThemesPage;
            root.render(h("div", { className: bodyClass }, h(Page, { key, onTitle: setTitle })));
        }

        function hide(clicked) {
            if (!panel) return;
            try { root.unmount(); } catch {}
            panel.remove();
            panel = root = currentKey = null;
            Object.values(tabs).forEach((t) => markSelected(t, false));
            column.querySelectorAll(".PagedSettingsDialog_PageContent").forEach((c) => { c.style.display = ""; });
            // Steam's React may think the clicked tab was already selected and skip re-rendering it
            if (!list.querySelector(".PagedSettingsDialog_PageListItem:not(." + TAB_CLASS + ").Active")) markSelected(clicked, true);
        }

        for (const [key, tab] of Object.entries(tabs)) tab.addEventListener("click", () => show(key));
        items.forEach((item) => item.addEventListener("click", () => hide(item)));
    }

    // ---------- "Millennium" button in the main window's menu bar (only with MILLENNIUM_INTEGRATION) ----------
    // A copy of the "Steam" button (same classes, so it looks and hovers the same) with the Millennium logo,
    // placed right after it, before "View". The copy carries no Steam handlers; clicking opens the Millennium window.
    const MENU_BUTTON_CLASS = "le-menu-button";

    // a copy of Steam's menu bar button with the Millennium logo and label
    function millenniumButtonFrom(steamButton) {
        const button = steamButton.cloneNode(true);
        const svg = button.querySelector("svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.innerHTML = LOGO_PATHS;
        setLabel(svg.parentNode, "Millennium", false); // the label is the text node next to the svg
        button.addEventListener("click", openMillenniumWindow);
        return button;
    }

    // Steam's menu bar (Steam, View, Friends, Games, Help). It used to be ".RootMenuBar" with ".RootMenuButton" buttons; newer
    // clients only have hashed class names, so the bar is found by what it holds: a row whose first button is the logo + "Steam"
    // and which also has "View". The answer is remembered for as long as the element stays in the page.
    function menuBar(doc) {
        const named = doc.querySelector(".RootMenuBar");
        if (named) return named;
        if (doc.__leMenuBar && doc.__leMenuBar.isConnected) return doc.__leMenuBar;
        for (const leaf of doc.querySelectorAll("div")) {
            if (leaf.childElementCount || leaf.textContent !== "View") continue;
            const bar = leaf.parentElement && leaf.parentElement.parentElement;
            const first = bar && bar.firstElementChild;
            if (first && first.querySelector("svg") && first.textContent.trim().startsWith("Steam")) { doc.__leMenuBar = bar; return bar; }
        }
        return null;
    }
    // Steam's own first button in the bar (not one of ours)
    const steamMenuButton = (bar) => bar && [...bar.children].find((c) => !c.classList.contains(MENU_BUTTON_CLASS) && !c.classList.contains(THEME_BUTTON_CLASS) && c.querySelector("svg"));

    function injectMenuButton(doc) {
        const bar = menuBar(doc);
        const steamButton = steamMenuButton(bar);
        if (!steamButton || !steamButton.querySelector("svg") || bar.querySelector("." + MENU_BUTTON_CLASS)) return;
        const button = millenniumButtonFrom(steamButton);
        button.classList.add(MENU_BUTTON_CLASS);
        // some themes hide menu bar buttons by position (e.g. NEVKO-UI-OLD hides the 2nd to 5th with visibility:hidden)
        button.style.setProperty("visibility", "visible", "important");
        steamButton.after(button);
    }

    // ---------- theme fix: menu bar button for themes that remove the extra menu buttons ----------
    // NEVKO-UI-OLD removes the 2nd to 5th menu bar button with "display: none !important" and keeps only a large,
    // logo-style Steam button, so the normal Millennium button above never shows there. When that happens (the normal
    // button is computed display:none) this adds a second, theme-matched button instead: a copy of the Steam button with
    // the theme's own "first button" look (logo + upper-case label), placed right after it, and the theme's navigation
    // bar (Library, Store, ...) is moved right to make room. Removed again as soon as the normal button shows.
    // Kept apart from injectMenuButton() on purpose: it is only a workaround for such themes.
    const THEME_BUTTON_CLASS = "le-menu-button-theme";

    function injectThemeMenuButton(doc) {
        const bar = menuBar(doc);
        if (!bar) return;
        const win = doc.defaultView;
        const normal = bar.querySelector("." + MENU_BUTTON_CLASS);
        const existing = bar.querySelector("." + THEME_BUTTON_CLASS);
        const nav = doc.querySelector(".SuperNavBar");
        const release = () => {
            if (nav && nav.style.getPropertyValue("left")) nav.style.removeProperty("left");
            ["width", "flex-shrink"].forEach((p) => bar.style.removeProperty(p));
            bar.querySelectorAll("[data-le-inert]").forEach((el) => { el.style.removeProperty("pointer-events"); el.removeAttribute("data-le-inert"); });
        };
        const hiddenByTheme = !!normal && win.getComputedStyle(normal).display === "none";
        if (!hiddenByTheme) { if (existing) { existing.remove(); release(); } return; }

        const steamButton = steamMenuButton(bar);
        if (!steamButton) return;
        // right edge of the Steam button's *content* (logo + label): measured from its children, because the button itself
        // stretches to fill the bar once the bar has been widened below
        const barRect = bar.getBoundingClientRect();
        const contentRange = doc.createRange();
        contentRange.selectNodeContents(steamButton.querySelector(".SteamButton") || (steamButton.querySelector("svg") && steamButton.querySelector("svg").parentElement) || steamButton);
        const left = Math.round(contentRange.getBoundingClientRect().right - barRect.left + 8);

        // the theme only hides buttons 2-5: the last one (Help) wraps onto a second row just under the bar, and the
        // widened bar lets it catch the mouse on the way down from the Steam button, opening the Help menu
        for (const el of bar.children) {
            if (el !== steamButton && el !== existing && !el.hasAttribute("data-le-inert") && win.getComputedStyle(el).display !== "none") {
                el.style.setProperty("pointer-events", "none", "important");
                el.setAttribute("data-le-inert", "");
            }
        }

        let button = existing;
        if (!button) {
            button = millenniumButtonFrom(steamButton);
            // drop Steam's hashed classes: the theme targets them (by position) to hide or restyle menu buttons
            button.className = THEME_BUTTON_CLASS;
            // the look the theme gives its (first) Steam button
            const look = win.getComputedStyle(steamButton);
            Object.assign(button.style, {
                position: "absolute", top: "0", height: look.height, boxSizing: "border-box", display: "flex", alignItems: "center", cursor: "pointer",
                color: look.color, textTransform: look.textTransform, letterSpacing: look.letterSpacing,
                fontWeight: look.fontWeight, fontSize: look.fontSize, padding: look.padding, zIndex: "5", whiteSpace: "nowrap",
            });
            if (win.getComputedStyle(bar).position === "static") bar.style.position = "relative";
            bar.append(button);
        }
        button.style.left = left + "px";
        // line up vertically with the Steam button (the theme gives it a -1px top margin)
        button.style.top = Math.round(steamButton.getBoundingClientRect().top - barRect.top) + "px";
        // the bar clips what lies outside it, so widen it to hold the button, and move the theme's navigation bar
        // (Library, Store, ...) clear of both
        const barWidth = left + button.offsetWidth + 8;
        if (parseInt(bar.style.getPropertyValue("width"), 10) !== barWidth) {
            bar.style.setProperty("width", barWidth + "px", "important");
            bar.style.setProperty("flex-shrink", "0", "important");
        }
        if (nav && parseInt(nav.style.getPropertyValue("left"), 10) !== barWidth) nav.style.setProperty("left", barWidth + "px", "important");
    }

    // ---------- Steam menu (only with MILLENNIUM_INTEGRATION) ----------
    // Hides the "Millennium" entry (the Millennium window has its own button in the menu bar). Hidden with display:none,
    // not removed, so Steam's React never loses a node.

    const STEAM_MENU_ITEM_CLASS = "le-steam-menu-millennium";

    // Steam's own "Millennium" entry is always hidden; with the setting on it is replaced by a copy that opens our window.
    // "Millennium Library Manager" is hidden unless the setting turns it back on.
    function tidySteamMenu(doc) {
        const box = menuBox(doc);
        if (!box) return;
        const ours = box.querySelector("." + STEAM_MENU_ITEM_CLASS);
        if (ours && !settings.steamMenuMillennium) ours.remove();
        for (const el of [...box.children]) {
            if (el.getAttribute("role") !== "menuitem" || el.classList.contains(STEAM_MENU_ITEM_CLASS) || el.classList.contains(RESTART_CLASS)) continue;
            const label = el.textContent.trim();
            if (label === "Millennium") {
                if (settings.steamMenuMillennium && !box.querySelector("." + STEAM_MENU_ITEM_CLASS)) {
                    el.after(cloneMenuItem(el, "Millennium", STEAM_MENU_ITEM_CLASS, openMillenniumWindow));
                }
                hideEl(el);
            } else if (label === "Millennium Library Manager") {
                if (settings.libraryManagerMenuItem) showEl(el); else hideEl(el);
            }
        }
        collapseSeparators(box);
    }

    // Hiding items can leave a divider next to another divider (or at an end). A divider is shown only when a visible
    // item sits before it and another after it; the ones we hide are marked so they come back when needed again.
    function collapseSeparators(box) {
        const kids = [...box.children];
        const isSeparator = (e) => e.tagName === "HR" || e.className.toString().includes("Separator");
        const isHiddenItem = (e) => !isSeparator(e) && e.style.display === "none";
        let previousIsItem = false;
        kids.forEach((el, index) => {
            if (!isSeparator(el)) { if (!isHiddenItem(el)) previousIsItem = true; return; }
            const itemAfter = kids.slice(index + 1).some((e) => !isSeparator(e) && !isHiddenItem(e));
            const show = previousIsItem && itemAfter;
            if (show) showEl(el, "leSep"); else hideEl(el, "leSep");
            if (el.style.display !== "none") previousIsItem = false;
        });
    }

    // ---------- "Restart" item in the Steam menu and the tray menu ----------
    // A copy of the menu's Exit item (same look), placed right above it so the two sit together. Restarts Steam.
    // If another plugin (Steam Librarian) already adds a "Restart" item, that one is hidden while ours is on.
    const RESTART_CLASS = "le-restart-item";
    const restartSteam = () => SteamClient.User.StartRestart(true);

    function syncRestartItem(doc, exitLabel, enabled) {
        const box = menuBox(doc);
        if (!box) return;
        const mine = box.querySelector("." + RESTART_CLASS);
        const items = [...box.children].filter((e) => e.classList.contains("contextMenuItem") && !e.classList.contains(RESTART_CLASS));
        const others = items.filter((e) => e.textContent.trim() === "Restart");
        if (!enabled) {
            if (mine) mine.remove();
            others.forEach((e) => showEl(e));
            return;
        }
        if (!mine) {
            const exit = items.find((e) => e.textContent.trim() === exitLabel);
            if (!exit) return;
            exit.before(cloneMenuItem(exit, "Restart", RESTART_CLASS, restartSteam));
        }
        others.forEach((e) => hideEl(e));
    }

    // ---------- "Millennium" item in the system tray menu (only with MILLENNIUM_INTEGRATION) ----------
    // The menu you get by right-clicking Steam's tray icon (a reused "contextmenu_N" window titled "Menu"). We copy its
    // "Settings" item (so it looks identical), place the copy right after it - same group - and open the window on click.
    // The copy carries no Steam handlers; the menu closes by itself once the Millennium window takes focus.
    const TRAY_ITEM_CLASS = "le-tray-millennium";

    function injectTrayItem(doc) {
        const box = menuBox(doc);
        if (!box) return;
        const existing = box.querySelector("." + TRAY_ITEM_CLASS);
        if (!settings.trayMillennium) { if (existing) existing.remove(); return; }
        if (existing) return;
        const items = [...box.children].filter((e) => e.classList.contains("contextMenuItem"));
        if (items.some((e) => e.textContent.trim() === "Millennium")) return; // e.g. Steam Librarian's own tray item
        const settingsItem = items.find((e) => e.textContent.trim() === "Settings");
        if (settingsItem) settingsItem.after(cloneMenuItem(settingsItem, "Millennium", TRAY_ITEM_CLASS, openMillenniumWindow));
    }

    // ---------- redirecting links to Millennium's settings page ----------
    // Millennium's "N updates available" notification (and a few other places) call Navigation.Navigate with
    // "/millennium/settings/<page>". We wrap that call and open the same page in our window instead.
    function installNavigationRedirect() {
        const navigation = API.Navigation;
        if (!navigation || navigation.__leRedirect || typeof navigation.Navigate !== "function") return;
        const original = navigation.Navigate;
        try {
            navigation.Navigate = function (path, ...rest) {
                if (settings.redirectMillennium && millenniumState === "ready" && typeof path === "string" && path.startsWith(MILLENNIUM_ROUTE)) {
                    const page = path.slice(MILLENNIUM_ROUTE.length).split("/").filter(Boolean)[0] || "general";
                    openMillenniumWindow(page);
                    return undefined;
                }
                return original.call(this, path, ...rest);
            };
            navigation.__leRedirect = true;
        } catch (e) {
            console.warn(LOG, "could not install the navigation redirect", e);
        }
    }

    // ---------- window hooks ----------

    function watchWindow(popup, fn, intervalMs, maxWaitMs = 10000) {
        if (popup.__leWatching) return;
        popup.__leWatching = true;
        // The popup's document is replaced after creation and Steam's React can rebuild what we touch,
        // so keep checking (cheap) for as long as the window is open.
        let misses = 0;
        const timer = setInterval(() => {
            const win = popup.m_popup;
            // the browser window may not exist yet when the hook fires; give it maxWaitMs
            if (!win) { if (++misses * intervalMs > maxWaitMs) clearInterval(timer); return; }
            if (win.closed) return clearInterval(timer);
            try { fn(win.document); } catch (e) { console.warn(LOG, "window patch failed", e); }
        }, intervalMs);
    }

    function onWindowCreated(win) {
        if (typeof win.m_strName !== "string") return;
        if (win.m_strName.startsWith("PopupWindow_")) {
            // (also hooks the Updates page if it is shown in one of Steam's own windows, so GitHub rows always use our Update button)
            watchWindow(win, (doc) => { inject(doc); if (millenniumState === "ready") patchUpdateRow(doc); }, 400);
        } else if (MILLENNIUM_INTEGRATION && win.m_strName.startsWith("SP Desktop_")) {
            watchWindow(win, (doc) => {
                if (millenniumState === "idle") loadMillenniumPages();
                if (millenniumState === "ready") { injectMenuButton(doc); injectThemeMenuButton(doc); }
            }, 400, 30000);
        } else if (win.m_strTitle === "Steam Root Menu" || win.m_strTitle === "Menu" || win.m_strName.startsWith("contextmenu_")) {
            // menus are reused "contextmenu_N" windows whose title says which menu they currently are
            watchWindow(win, (doc) => {
                const title = win.m_strTitle;
                if (title !== "Steam Root Menu" && title !== "Menu") return;
                if (title === "Steam Root Menu") syncRestartItem(doc, "Exit", settings.steamMenuRestart);
                else syncRestartItem(doc, "Exit Steam", settings.trayRestart);
                if (!MILLENNIUM_INTEGRATION) return;
                if (millenniumState === "idle") loadMillenniumPages();
                if (millenniumState !== "ready") return;
                if (title === "Menu") injectTrayItem(doc); else tidySteamMenu(doc);
            }, 50, Infinity);
        }
    }

    function start() {
        console.log(LOG, "Frontend startup");
        if (MILLENNIUM_INTEGRATION) {
            // as early as possible, so the startup "N updates available" notice already excludes skipped ones
            if (!installUpdateFilter()) {
                const retry = setInterval(() => { if (installUpdateFilter()) clearInterval(retry); }, 100);
            }
            loadMillenniumPages();
            installNavigationRedirect();
            if (ResizablePopup) API.routerHook.addGlobalComponent("LibrarianExtendedMillennium", MillenniumPopupHost, API.EUIMode.Desktop);
        }
        // this plugin's settings, shown wherever Millennium lists plugin settings ("Configure" in the Plugins page)
        window.MILLENNIUM_SIDEBAR_NAVIGATION_PANELS[pluginName] = {
            title: "Librarian Extended",
            icon: h(API.IconsModule.Settings, null),
            content: h(LibrarianSettings),
        };
        API.Millennium.AddWindowCreateHook(onWindowCreated);
        Object.assign(window.PLUGIN_LIST[pluginName], { openMillenniumWindow, clearSkippedUpdates });
        ghStartupCheck();
    }

    return { default: start };
}();

async function ExecutePluginModule() {
    Object.assign(window.PLUGIN_LIST[pluginName], {
        ...PluginEntryPointMain,
        __millennium_internal_plugin_name_do_not_use_or_change__: pluginName,
    });
    await PluginEntryPointMain.default();
    MILLENNIUM_BACKEND_IPC.postMessage(1, { pluginName });
}
ExecutePluginModule();
