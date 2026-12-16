local json = require("json")
local logger = require("logger")
local millennium = require("millennium")
local fs = require("fs")
local utils = require("utils")

-- Installs a plugin or theme from an archive (.zip, .7z, .rar, .tar.*): the Plugins / Themes page uploads it in chunks
-- (UploadChunk), then the install script unpacks it, finds its manifest (plugin.json / skin.json) and copies that folder
-- into the plugins / themes directory. An already installed copy (found by the manifest's name, since its folder can be
-- named differently) is replaced; .json data files it saved in its folder are kept.
local INSTALL_SCRIPT = [==[
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$tmp = Join-Path $env:TEMP ('le-install-' + [guid]::NewGuid())

# some manifests (e.g. NEVKO-UI's skin.json) have a property with an empty name, which ConvertFrom-Json rejects
function Get-ManifestName($path) {
    $text = Get-Content -Raw $path
    try { return ($text | ConvertFrom-Json).name } catch {
        Add-Type -AssemblyName System.Web.Extensions
        $parser = New-Object System.Web.Script.Serialization.JavaScriptSerializer
        $parser.MaxJsonLength = [int]::MaxValue
        return $parser.DeserializeObject($text)['name']
    }
}

# unpacks any common archive; the type is read from the file's first bytes, not from its name
function Expand-AnyArchive($file, $target) {
    $head = New-Object byte[] 8
    $stream = [IO.File]::OpenRead($file)
    [void]$stream.Read($head, 0, 8)
    $stream.Dispose()
    $hex = ($head | ForEach-Object { $_.ToString('x2') }) -join ''
    $kind = 'tar'
    if ($hex.StartsWith('504b')) { $kind = 'zip' }
    elseif ($hex.StartsWith('377abcaf271c')) { $kind = '7z' }
    elseif ($hex.StartsWith('52617221')) { $kind = 'rar' }
    elseif ($hex.StartsWith('1f8b')) { $kind = 'tar.gz' }
    elseif ($hex.StartsWith('425a68')) { $kind = 'tar.bz2' }
    elseif ($hex.StartsWith('fd377a585a')) { $kind = 'tar.xz' }
    New-Item -ItemType Directory $target | Out-Null
    $named = "$file.$kind"
    Move-Item $file $named
    $sevenZip = @("$env:ProgramFiles\7-Zip\7z.exe", "${env:ProgramFiles(x86)}\7-Zip\7z.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
    if (-not $sevenZip) { $found = Get-Command 7z.exe -ErrorAction SilentlyContinue; if ($found) { $sevenZip = $found.Source } }
    $useSevenZip = ($kind -eq '7z' -or $kind -eq 'rar') -and $sevenZip
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'

    # refuse an archive that would write outside the target ("..", absolute paths, drive letters) or that is absurdly large,
    # by reading its list of entries *before* anything is extracted
    $names = @()
    if ($kind -eq 'zip') {
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $zip = [IO.Compression.ZipFile]::OpenRead($named)
        try {
            $total = 0
            foreach ($entry in $zip.Entries) { $names += $entry.FullName; $total += $entry.Length }
            if ($total -gt 2GB) { throw 'The archive is too large to install (over 2 GB unpacked).' }
        } finally { $zip.Dispose() }
    } elseif ($useSevenZip) {
        $names = @(& $sevenZip l -slt -ba $named | ForEach-Object { if ($_ -match '^Path = (.+)$') { $Matches[1] } })
    } else {
        $names = @(& "$env:SystemRoot\System32\tar.exe" -tf $named)
    }
    foreach ($n in $names) {
        $n = ([string]$n) -replace '\\', '/'
        if ($n.StartsWith('/') -or $n -match '^[A-Za-z]:' -or (($n -split '/') -contains '..')) {
            $ErrorActionPreference = $previous
            throw 'The archive contains unsafe paths (..), so it was not installed.'
        }
    }

    if ($kind -eq 'zip') { $ErrorActionPreference = $previous; Expand-Archive $named $target; return }
    if ($useSevenZip) { & $sevenZip x -y "-o$target" $named *> $null }
    else { & "$env:SystemRoot\System32\tar.exe" -xf $named -C $target *> $null }
    $code = $LASTEXITCODE
    $ErrorActionPreference = $previous
    if ($code -ne 0) { throw "Could not unpack this .$kind archive. Installing 7-Zip adds support for more formats." }
}

try {
    New-Item -ItemType Directory $tmp | Out-Null
    $archive = "$tmp\archive.bin"
    [IO.File]::WriteAllBytes($archive, [Convert]::FromBase64String((Get-Content -Raw $args[0])))
    Expand-AnyArchive $archive "$tmp\x"
    # no link may point out of the unpacked folder, and an archive can never carry its own update source (that file is only ever written below)
    if (Get-ChildItem "$tmp\x" -Recurse -Force | Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint }) { throw 'The archive contains links, so it was not installed.' }
    Get-ChildItem "$tmp\x" -Recurse -Force -File -Filter '.librarian-source.json' | Remove-Item -Force

    # arguments: 0 archive file, 1 plugins/themes folder, 2 manifest file name or 'auto' (plugin.json or skin.json, whichever is there),
    # 3 update-source file to store ('none' for none), 4 themes folder (for 'auto'), 5 folder to install into ('none' to work it out)
    $auto = $args[2] -eq 'auto'
    $manifest = $null
    foreach ($candidate in $(if ($auto) { @('plugin.json', 'skin.json') } else { @($args[2]) })) {
        $found = Get-ChildItem "$tmp\x" -Recurse -Filter $candidate -File | Sort-Object { $_.FullName.Length } | Select-Object -First 1
        if ($found -and (-not $manifest -or $found.FullName.Length -lt $manifest.FullName.Length)) { $manifest = $found }
    }
    if (-not $manifest) { throw $(if ($auto) { 'No plugin.json or skin.json found in the archive: it is neither a Millennium plugin nor a theme.' } else { 'No ' + $args[2] + ' found in the archive.' }) }
    $isTheme = $manifest.Name -eq 'skin.json'
    $root = $args[1]
    if ($auto -and $isTheme) { $root = $args[4] }
    $name = Get-ManifestName $manifest.FullName
    if (-not $name -or $name -notmatch '^[A-Za-z0-9._ -]+$') { throw ($manifest.Name + ' has no valid name.') }

    # the folder to install into: the one already holding this plugin / theme, else the archive's own folder, else its name
    $dest = $null
    if ($args[5] -ne 'none') {
        $dest = [IO.Path]::GetFullPath($args[5])
        if (-not $dest.StartsWith([IO.Path]::GetFullPath($root).TrimEnd('\') + '\')) { throw 'Invalid folder.' }
    }
    foreach ($dir in $(if ($dest) { @() } else { Get-ChildItem $root -Directory })) {
        $existing = Join-Path $dir.FullName $manifest.Name
        $sameName = $false
        try { $sameName = (Test-Path $existing) -and ((Get-ManifestName $existing) -eq $name) } catch { }
        if ($sameName) { $dest = $dir.FullName; break }
    }
    if (-not $dest) {
        $folder = $manifest.Directory.Name
        if ($manifest.Directory.FullName -eq "$tmp\x" -or $folder -notmatch '^[A-Za-z0-9._ -]+$') { $folder = $name }
        $dest = Join-Path $root $folder
    }

    $replaced = Test-Path $dest
    # a replaced plugin keeps the data files it saved in its own folder (settings and the like: .json files that are not part of the plugin itself)
    if ($replaced) {
        # a git checkout would lose its history, and a store-managed folder is Millennium's to update (it is only refused for GitHub installs and updates)
        if (Test-Path "$dest\.git") { throw "$name is a git checkout, so it was not replaced (its history would be lost)." }
        if ($args[3] -ne 'none' -and (Test-Path "$dest\metadata.json")) { throw "$name is managed by Millennium's store, so it is updated there, not from GitHub." }
        $skip = '^(plugin|skin|metadata|manifest|package|package-lock|tsconfig.*|\.librarian-source)\.json$'
        $kept = @(Get-ChildItem $dest -Recurse -File -Filter *.json | Where-Object { $_.Name -notmatch $skip -and $_.FullName -notmatch '[\\/](\.millennium|node_modules)[\\/]' })
        foreach ($f in $kept) {
            $copy = Join-Path "$tmp\kept" $f.FullName.Substring($dest.Length).TrimStart('\', '/')
            New-Item -ItemType Directory (Split-Path $copy) -Force | Out-Null
            Copy-Item $f.FullName $copy
        }
        # the old folder is only moved aside (that fails at once if something holds it open), and put back if copying the new one fails
        $backup = "$dest.le-old"
        if (Test-Path $backup) { Remove-Item $backup -Recurse -Force }
        Move-Item $dest $backup
    }
    try {
        Copy-Item $manifest.Directory.FullName $dest -Recurse
        if (Test-Path "$tmp\kept") { Copy-Item "$tmp\kept\*" $dest -Recurse -Force }
        if ($args[3] -ne 'none') { Copy-Item $args[3] (Join-Path $dest '.librarian-source.json') -Force }
    } catch {
        if ($replaced) {
            if (Test-Path $dest) { Remove-Item $dest -Recurse -Force -ErrorAction SilentlyContinue }
            Move-Item $backup $dest
        }
        throw
    }
    if ($replaced) { Remove-Item $backup -Recurse -Force -ErrorAction SilentlyContinue }
    @{ success = $true; name = $name; replaced = $replaced; kind = $(if ($isTheme) { 'theme' } else { 'plugin' }); folder = (Split-Path $dest -Leaf) } | ConvertTo-Json -Compress
} catch {
    @{ success = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress
} finally {
    Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item $args[0] -Force -ErrorAction SilentlyContinue
}
]==]

local function write_file(path, content, mode)
	local file = io.open(path, mode or "wb")
	if not file then return false end
	file:write(content)
	file:close()
	return true
end

-- Zips a plugin / theme folder to a place the user picks in a Save dialog (suggesting "<folder>.zip" in Downloads).
-- The files are added one by one, opened so that other programs may keep them open, so one locked file cannot fail it.
local EXPORT_SCRIPT = [==[
$ErrorActionPreference = 'Stop'
# The Save dialog must not belong to a process that was started hidden (its window would stay invisible), so this
# script runs itself again in a child process that has no console but is not hidden, and passes on its answer.
if (-not $env:LE_EXPORT_CHILD) {
    $env:LE_EXPORT_CHILD = '1'
    $info = New-Object System.Diagnostics.ProcessStartInfo 'powershell.exe'
    $info.Arguments = '-NoProfile -NonInteractive -STA -ExecutionPolicy Bypass -File "' + $PSCommandPath + '" "' + $args[0] + '"'
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardOutput = $true
    $child = [System.Diagnostics.Process]::Start($info)
    $child.StandardOutput.ReadToEnd()
    $child.WaitForExit()
    return
}
try {
    $src = $args[0]
    if (-not (Test-Path $src)) { throw 'Folder not found.' }
    $name = Split-Path $src -Leaf
    try { $downloads = (New-Object -ComObject Shell.Application).Namespace('shell:Downloads').Self.Path } catch { $downloads = Join-Path $env:USERPROFILE 'Downloads' }
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    # an invisible always-on-top owner window, so the dialog opens in front of Steam
    $owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false; Opacity = 0; FormBorderStyle = 'None'; StartPosition = 'CenterScreen' }
    $owner.Show()
    $owner.Activate()
    $dialog = New-Object System.Windows.Forms.SaveFileDialog -Property @{ Title = "Export $name"; Filter = 'Zip archive (*.zip)|*.zip'; FileName = "$name.zip"; InitialDirectory = $downloads; OverwritePrompt = $true }
    $picked = $dialog.ShowDialog($owner)
    $owner.Dispose()
    if ($picked -ne [System.Windows.Forms.DialogResult]::OK) { @{ success = $false; cancelled = $true } | ConvertTo-Json -Compress; return }
    $dest = $dialog.FileName
    if (Test-Path $dest) { Remove-Item $dest -Force }
    $rootLength = (Get-Item $src).FullName.TrimEnd('\').Length + 1
    $zip = [IO.Compression.ZipFile]::Open($dest, 'Create')
    try {
        foreach ($file in Get-ChildItem $src -Recurse -File -Force | Where-Object { $_.Name -ne '.librarian-source.json' }) { # the update source stays with this install
            $entry = $zip.CreateEntry($name + '/' + $file.FullName.Substring($rootLength).Replace('\', '/'), [IO.Compression.CompressionLevel]::Optimal)
            $out = $entry.Open()
            try {
                $in = New-Object IO.FileStream($file.FullName, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite)
                try { $in.CopyTo($out) } finally { $in.Dispose() }
            } finally { $out.Dispose() }
        }
    } finally { $zip.Dispose() }
    @{ success = $true; path = $dest } | ConvertTo-Json -Compress
} catch {
    @{ success = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress
}
]==]

-- Everything that talks to GitHub. One request file (JSON, argument 0) says what to do ("action"):
--   check       lists the installed plugins / themes that carry a .librarian-source.json and asks GitHub for each one's latest release
--   download    finds a release (the latest, a given tag, or the latest of the repo a folder came from), picks its .zip asset (else the
--               source zip) and saves it, base64 encoded, where the installer expects an upload
--   token-set   checks a personal access token with GitHub and stores it encrypted for this Windows user (DPAPI)
-- The token is only ever sent to api.github.com / github.com, never to the download servers a release redirects to.
local GITHUB_SCRIPT = [==[
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System.Web.Extensions

$script:rate = @{ remaining = $null; reset = $null }
$script:limited = $false
$script:status = 0

# pure ASCII output: the console code page would garble anything else
function Out-Json($value) {
    $text = $value | ConvertTo-Json -Compress -Depth 8
    [regex]::Replace($text, '[^\x00-\x7F]', { param($m) '\u{0:x4}' -f [int][char]$m.Value })
}

function Get-Prop($object, $name) {
    if ($object -is [System.Collections.IDictionary]) { if ($object.Contains($name)) { return $object[$name] } else { return $null } }
    return $object.$name
}

# some manifests (e.g. NEVKO-UI's skin.json) have a property with an empty name, which ConvertFrom-Json rejects
function Read-Json($path) {
    $text = [IO.File]::ReadAllText($path)
    try { return $text | ConvertFrom-Json } catch {
        $parser = New-Object System.Web.Script.Serialization.JavaScriptSerializer
        $parser.MaxJsonLength = [int]::MaxValue
        return $parser.DeserializeObject($text)
    }
}

function Get-Token($file) {
    if (-not $file -or -not (Test-Path $file)) { return $null }
    try {
        $secure = ConvertTo-SecureString ([IO.File]::ReadAllText($file).Trim())
        return [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
    } catch { return $null }
}

function Read-Rate($headers) {
    if (-not $headers) { return }
    $remaining = $headers['X-RateLimit-Remaining']
    $reset = $headers['X-RateLimit-Reset']
    if ($remaining) { $script:rate.remaining = [int]$remaining }
    if ($reset) { $script:rate.reset = [int64]$reset }
}

# a readable message for a failed request; sets $script:status (the HTTP status, 0 if there was none)
function Convert-WebError($err) {
    $ex = $err.Exception
    if ($ex.InnerException -is [Net.WebException]) { $ex = $ex.InnerException } # a .NET call's error arrives wrapped
    $response = $ex.Response
    $script:status = 0
    if (-not $response) {
        if ($ex.Status -in 'NameResolutionFailure', 'ConnectFailure', 'Timeout', 'ConnectionClosed', 'ReceiveFailure', 'SendFailure', 'ProxyNameResolutionFailure') {
            return 'No network connection: GitHub could not be reached.'
        }
        return 'Could not reach GitHub: ' + $ex.Message
    }
    Read-Rate $response.Headers
    $script:status = [int]$response.StatusCode
    $message = ''
    try { $message = (New-Object IO.StreamReader($response.GetResponseStream())).ReadToEnd() | ConvertFrom-Json | ForEach-Object { $_.message } } catch { }
    if (($script:status -eq 403 -or $script:status -eq 429) -and ($script:rate.remaining -eq 0 -or $message -match 'rate limit')) {
        $script:limited = $true
        $when = ''
        if ($script:rate.reset) { $when = ' Try again after ' + [DateTimeOffset]::FromUnixTimeSeconds($script:rate.reset).LocalDateTime.ToString('HH:mm') + '.' }
        return 'GitHub rate limit reached (60 requests an hour without an access token).' + $when
    }
    if ($script:status -eq 401) { return 'GitHub rejected the access token.' }
    return "GitHub answered $($script:status): $message"
}

# one GET, following redirects by hand so the token never leaves github.com / api.github.com; saves to $outFile when given
function Send-Request($url, $token, $accept, $outFile) {
    $current = $url
    for ($hop = 0; $hop -lt 6; $hop++) {
        $uri = [Uri]$current
        $headers = @{ 'User-Agent' = 'Librarian-Extended'; 'Accept' = $accept }
        if ($token -and ($uri.Host -eq 'api.github.com' -or $uri.Host -eq 'github.com')) {
            $headers['Authorization'] = "Bearer $token"
            $headers['X-GitHub-Api-Version'] = '2022-11-28'
        }
        $web = [Net.HttpWebRequest]::Create($uri)
        $web.UserAgent = 'Librarian-Extended'
        $web.Accept = $accept
        $web.AllowAutoRedirect = $false
        $web.Timeout = 60000
        foreach ($key in @($headers.Keys)) { if ($key -ne 'User-Agent' -and $key -ne 'Accept') { $web.Headers.Add($key, $headers[$key]) } }
        try { $response = $web.GetResponse() } catch { throw (Convert-WebError $_) }
        try {
            Read-Rate $response.Headers
            $code = [int]$response.StatusCode
            if ($code -ge 300 -and $code -lt 400 -and $response.Headers['Location']) {
                $current = (New-Object Uri $uri, $response.Headers['Location']).AbsoluteUri
                continue
            }
            $stream = $response.GetResponseStream()
            if ($outFile) {
                $file = [IO.File]::Create($outFile)
                try { $stream.CopyTo($file) } finally { $file.Dispose() }
                return $null
            }
            $reader = New-Object IO.StreamReader($stream, [Text.Encoding]::UTF8)
            return @{ Content = $reader.ReadToEnd() }
        } finally { $response.Close() }
    }
    throw 'GitHub redirected too many times.'
}

function Get-Release($owner, $repo, $tag, $token) {
    $base = 'https://api.github.com/repos/' + [Uri]::EscapeDataString($owner) + '/' + [Uri]::EscapeDataString($repo) + '/releases'
    $url = if ($tag) { "$base/tags/" + [Uri]::EscapeDataString($tag) } else { "$base/latest" }
    try { $response = Send-Request $url $token 'application/vnd.github+json' $null }
    catch {
        if ($script:status -eq 404) {
            if ($tag) { throw "$owner/$repo has no release tagged $tag." }
            throw "$owner/$repo has no published releases (or it is private: add an access token)."
        }
        throw
    }
    return $response.Content | ConvertFrom-Json
}

# the .zip asset to install: a release can carry several, so the one named after the repo wins
function Select-Asset($release, $repo) {
    $zips = @($release.assets | Where-Object { $_.name -match '\.zip$' -and $_.state -eq 'uploaded' })
    if ($zips.Count -eq 0) { return $null }
    $named = $zips | Where-Object { $_.name -like "$repo*" } | Select-Object -First 1
    if ($named) { return $named }
    return $zips[0]
}

# owner/repo as the folder's own .librarian-source.json says (the caller never supplies them for an update)
function Read-Source($folder) {
    $file = Join-Path $folder '.librarian-source.json'
    if (-not (Test-Path $file)) { throw 'This item was not installed from GitHub by Librarian Extended.' }
    $source = Read-Json $file
    $owner = [string](Get-Prop $source 'owner'); $repo = [string](Get-Prop $source 'repo')
    if ($owner -notmatch '^[A-Za-z0-9._-]+$' -or $repo -notmatch '^[A-Za-z0-9._-]+$') { throw 'The update source of this item is not valid.' }
    return @{ owner = $owner; repo = $repo; tag = [string](Get-Prop $source 'tag') }
}

function Test-Managed($folder) { return (Test-Path "$folder\.git") -or (Test-Path "$folder\metadata.json") }

try {
    $request = Read-Json $args[0]
    $action = $request.action
    $token = Get-Token $request.tokenFile

    if ($action -eq 'check') {
        $items = @()
        foreach ($spec in @(@('plugin', $request.pluginsDir, 'plugin.json'), @('theme', $request.themesDir, 'skin.json'))) {
            foreach ($dir in @(Get-ChildItem $spec[1] -Directory -ErrorAction SilentlyContinue)) {
                if (-not (Test-Path "$($dir.FullName)\.librarian-source.json")) { continue }
                try { $source = Read-Source $dir.FullName } catch { continue }
                $title = $dir.Name
                try {
                    $manifest = Read-Json (Join-Path $dir.FullName $spec[2])
                    $label = (Get-Prop $manifest 'common_name'); if (-not $label) { $label = Get-Prop $manifest 'name' }
                    if ($label) { $title = [string]$label }
                } catch { }
                $item = @{ kind = $spec[0]; folder = $dir.Name; name = $title; owner = $source.owner; repo = $source.repo; tag = $source.tag; managed = [bool](Test-Managed $dir.FullName) }
                if (-not $item.managed) {
                    if ($script:limited) { $item.error = 'GitHub rate limit reached.' }
                    else {
                        try { $release = Get-Release $source.owner $source.repo $null $token; $item.latest = [string]$release.tag_name; $item.published = [string]$release.published_at }
                        catch { $item.error = $_.Exception.Message }
                    }
                }
                $items += $item
            }
        }
        Out-Json @{ success = $true; items = $items; limited = $script:limited; remaining = $script:rate.remaining; reset = $script:rate.reset }
    }
    elseif ($action -eq 'download') {
        $owner = [string]$request.owner; $repo = [string]$request.repo; $tag = [string]$request.tag
        if ($request.fromFolder) {
            if (Test-Managed $request.fromFolder) { throw 'This item is managed by Millennium, so it is updated there, not from GitHub.' }
            $source = Read-Source $request.fromFolder
            $owner = $source.owner; $repo = $source.repo; $tag = ''
        }
        if ($owner -notmatch '^[A-Za-z0-9._-]+$' -or $repo -notmatch '^[A-Za-z0-9._-]+$') { throw 'Invalid repository.' }
        $release = Get-Release $owner $repo $tag $token
        $asset = Select-Asset $release $repo
        if ($asset) {
            $url = if ($token) { $asset.url } else { $asset.browser_download_url }
            $assetName = [string]$asset.name
        } else {
            if (-not $release.zipball_url) { throw "Release $($release.tag_name) has no .zip file to install." }
            $url = $release.zipball_url
            $assetName = 'source code (zip)'
        }
        $bin = Join-Path $env:TEMP ('le-download-' + [guid]::NewGuid() + '.bin')
        try {
            [void](Send-Request $url $token 'application/octet-stream' $bin)
            $length = (Get-Item $bin).Length
            $head = New-Object byte[] 4
            $stream = [IO.File]::OpenRead($bin); [void]$stream.Read($head, 0, 4); $stream.Dispose()
            if ($length -lt 100 -or $head[0] -ne 0x50 -or $head[1] -ne 0x4B) { throw "What GitHub sent for release $($release.tag_name) is not a valid zip archive." }
            [IO.File]::WriteAllText($request.out, [Convert]::ToBase64String([IO.File]::ReadAllBytes($bin)))
        } finally { Remove-Item $bin -Force -ErrorAction SilentlyContinue }
        Out-Json @{ success = $true; owner = $owner; repo = $repo; tag = [string]$release.tag_name; asset = $assetName; remaining = $script:rate.remaining }
    }
    elseif ($action -eq 'token-set') {
        # a bad token is found out now, not at the next update; /rate_limit does not count against the limit
        try { [void](Send-Request 'https://api.github.com/rate_limit' $request.token 'application/vnd.github+json' $null) }
        catch { throw $_.Exception.Message }
        New-Item -ItemType Directory (Split-Path $request.tokenFile) -Force | Out-Null
        [IO.File]::WriteAllText($request.tokenFile, (ConvertTo-SecureString $request.token -AsPlainText -Force | ConvertFrom-SecureString))
        Out-Json @{ success = $true; limit = $script:rate.remaining }
    }
    else { throw 'Unknown action.' }
} catch {
    Out-Json @{ success = $false; error = $_.Exception.Message; limited = $script:limited; reset = $script:rate.reset }
}
]==]

local run_counter = 0

-- runs a PowerShell script (hidden) with the given arguments and returns its JSON result
local function run(script_text, arguments)
	run_counter = run_counter + 1
	local script = fs.join(utils.get_backend_path(), "run-" .. tostring(os.time()) .. "-" .. run_counter .. ".ps1")
	if not write_file(script, script_text) then
		return json.encode({ success = false, error = "Could not write temporary files." })
	end
	local quoted = {}
	for _, argument in ipairs(arguments) do quoted[#quoted + 1] = '"' .. argument .. '"' end
	local output = utils.exec('powershell -NoProfile -NonInteractive -STA -WindowStyle Hidden -ExecutionPolicy Bypass -File "' .. script .. '" ' .. table.concat(quoted, " "))
	os.remove(script)
	local ok, result = pcall(json.decode, output)
	if not ok or type(result) ~= "table" then
		logger:error("script returned: " .. tostring(output))
		return json.encode({ success = false, error = "The installer did not respond." })
	end
	return json.encode(result)
end

local function plugins_dir()
	return fs.parent_path(fs.parent_path(utils.get_backend_path()))
end

local function themes_dir()
	return fs.join(fs.parent_path(plugins_dir()), "themes")
end

-- an upload is a base64 text file built from chunks: large archives do not fit in one call
local function upload_path(upload_id)
	if type(upload_id) ~= "string" or not upload_id:match("^[%w_-]+$") then return nil end
	return fs.join(utils.get_backend_path(), "upload-" .. upload_id .. ".b64")
end

-- one JSON argument ({ id, index, chunk }): with several arguments Millennium passes them by alphabetical key, not by name
function UploadChunk(payload)
	local ok, request = pcall(json.decode, payload)
	if not ok or type(request) ~= "table" then return json.encode({ success = false, error = "Invalid upload." }) end
	local path = upload_path(request.id)
	if not path or type(request.chunk) ~= "string" then return json.encode({ success = false, error = "Invalid upload." }) end
	-- chunk 0 starts the file over, the others append
	if not write_file(path, request.chunk, tonumber(request.index) == 0 and "wb" or "ab") then
		return json.encode({ success = false, error = "Could not store the upload." })
	end
	return json.encode({ success = true })
end

-- `source` (path of an update-source file) and `into` (a folder to install into) are only given for GitHub installs and updates; 'none' means none
local function install(upload_id, directory, manifest, source, into)
	local path = upload_path(upload_id)
	if not path then return json.encode({ success = false, error = "Invalid upload." }) end
	local result = run(INSTALL_SCRIPT, { path, directory, manifest, source or "none", themes_dir(), into or "none" })
	os.remove(path) -- the script removes it too; this covers a script that never started
	return result
end

-- `name` is a folder name from Millennium's plugin / theme list; never a path
local function export(directory, name)
	if type(name) ~= "string" or name == "" or name:find("[\\/]") or name:find("..", 1, true) then
		return json.encode({ success = false, error = "Invalid name." })
	end
	return run(EXPORT_SCRIPT, { fs.join(directory, name) })
end

function InstallPluginArchive(upload_id)
	return install(upload_id, plugins_dir(), "plugin.json")
end

function InstallThemeArchive(upload_id)
	return install(upload_id, themes_dir(), "skin.json")
end

function ExportPluginZip(name)
	return export(plugins_dir(), name)
end

function ExportThemeZip(name)
	return export(themes_dir(), name)
end

-- ---------- GitHub installs and updates ----------

local function fail(message, extra)
	local result = extra or {}
	result.success = false
	result.error = message
	return json.encode(result)
end

-- the personal access token lives outside the plugin folder (so exporting the plugin never carries it), encrypted for this Windows user
local function token_file()
	local base = os.getenv("LOCALAPPDATA")
	if not base or base == "" then return nil end
	return fs.join(fs.join(base, "LibrarianExtended"), "github-token.dat")
end

-- runs the GitHub script with a request table and returns its decoded answer
local function github(request)
	request.tokenFile = request.tokenFile or token_file()
	run_counter = run_counter + 1
	local path = fs.join(utils.get_backend_path(), "request-" .. tostring(os.time()) .. "-" .. run_counter .. ".json")
	if not write_file(path, json.encode(request)) then return { success = false, error = "Could not write temporary files." } end
	local answer = json.decode(run(GITHUB_SCRIPT, { path }))
	os.remove(path)
	return answer
end

-- "https://github.com/<owner>/<repo>[.git]" and ".../releases/tag/<tag>" (also without https:// or with www.) -> owner, repo, tag
local function parse_github(url)
	if type(url) ~= "string" then return nil end
	url = url:gsub("^%s+", ""):gsub("%s+$", "")
	local rest = url:match("^https?://github%.com/(.+)$") or url:match("^https?://www%.github%.com/(.+)$") or url:match("^github%.com/(.+)$")
	if not rest then return nil end
	local owner, repo, tail = rest:match("^([%w%._%-]+)/([%w%._%-]+)(.*)$")
	if not owner then return nil end
	repo = repo:gsub("%.git$", "")
	if owner == "." or owner == ".." or repo == "" or repo == "." or repo == ".." then return nil end
	local tag = tail:match("^/releases/tag/([^?#]+)")
	if tag then
		tag = tag:gsub("%%(%x%x)", function(hex) return string.char(tonumber(hex, 16)) end)
		if tag:find("%c") then return nil end
	end
	return owner, repo, tag
end

local function iso_now()
	return os.date("!%Y-%m-%dT%H:%M:%SZ")
end

-- downloads a release (see the GitHub script) and installs it through the same installer as archive imports,
-- storing where it came from. `folder` (an update) installs into that folder and takes owner/repo from it.
local function github_install(request, directory, manifest, into)
	run_counter = run_counter + 1
	local upload_id = "gh" .. tostring(os.time()) .. "x" .. run_counter
	local path = upload_path(upload_id)
	request.action = "download"
	request.out = path
	local downloaded = github(request)
	if not downloaded.success then
		os.remove(path)
		return json.encode(downloaded)
	end
	local source = fs.join(utils.get_backend_path(), "source-" .. upload_id .. ".json")
	write_file(source, json.encode({ owner = downloaded.owner, repo = downloaded.repo, tag = downloaded.tag, asset = downloaded.asset, installed = iso_now() }))
	local result = json.decode(install(upload_id, directory, manifest, source, into))
	os.remove(source)
	if result.success then
		result.owner, result.repo, result.tag, result.asset = downloaded.owner, downloaded.repo, downloaded.tag, downloaded.asset
	end
	return json.encode(result)
end

-- one JSON argument ({ url }): installs a plugin or theme from a GitHub link; which of the two it is comes from its manifest
function GithubInstall(payload)
	local ok, request = pcall(json.decode, payload)
	if not ok or type(request) ~= "table" then return fail("Invalid request.") end
	local owner, repo, tag = parse_github(request.url)
	if not owner then return fail("That is not a GitHub repository link. Use https://github.com/<owner>/<repo>.") end
	return github_install({ owner = owner, repo = repo, tag = tag }, plugins_dir(), "auto")
end

-- lists every item installed from GitHub with its latest release (the frontend decides what counts as newer)
function GithubCheck(payload)
	return json.encode(github({ action = "check", pluginsDir = plugins_dir(), themesDir = themes_dir() }))
end

-- one JSON argument ({ kind, folder }): updates one item from the repo recorded in its own folder
function GithubUpdate(payload)
	local ok, request = pcall(json.decode, payload)
	if not ok or type(request) ~= "table" then return fail("Invalid request.") end
	local folder = request.folder
	if (request.kind ~= "plugin" and request.kind ~= "theme") or type(folder) ~= "string" or folder == "" or folder:find("[\\/:]") or folder:find("..", 1, true) then
		return fail("Invalid item.")
	end
	local directory = request.kind == "plugin" and plugins_dir() or themes_dir()
	local into = fs.join(directory, folder)
	return github_install({ fromFolder = into }, directory, request.kind == "plugin" and "plugin.json" or "skin.json", into)
end

-- one JSON argument ({ token })
function GithubTokenSet(payload)
	local ok, request = pcall(json.decode, payload)
	local file = token_file()
	if not ok or type(request) ~= "table" or type(request.token) ~= "string" or not request.token:match("^[%w_%-]+$") then
		return fail("That does not look like a GitHub token.")
	end
	if not file then return fail("Could not find a place to store the token.") end
	return json.encode(github({ action = "token-set", token = request.token, tokenFile = file }))
end

function GithubTokenClear(payload)
	local file = token_file()
	if file then os.remove(file) end
	return json.encode({ success = true })
end

function GithubTokenStatus(payload)
	local file = token_file()
	local handle = file and io.open(file, "rb")
	if handle then handle:close() end
	return json.encode({ success = true, set = handle ~= nil })
end

local function on_load()
	logger:info("Librarian Extended backend loaded with Millennium " .. millennium.version())
	millennium.ready()
end

return {
	on_frontend_loaded = function() end,
	on_load = on_load,
	on_unload = function() end,
}
