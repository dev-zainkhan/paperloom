# Sets JAVA_HOME / ANDROID_HOME / PATH for Android builds in the current PowerShell session.
# Dot-source it:  . .\scripts\env.ps1
#
# Everything the build downloads or generates (Gradle cache, temp files, npm cache,
# portable JDK) goes into .build-cache\, never onto drive C:.
#
# The Android NDK (needed for this app's C++ modules) fails with hundreds of
# "undefined symbol" linker errors when any path it touches contains a space, so:
#   - if the project folder has a space (e.g. "D:\pdf scanner"), native builds run in a
#     synced copy at <drive>:\paperloom-build. You keep working in the original folder.
#   - an SDK under a path with spaces (e.g. C:\Users\Zain Khan\...) is reached through
#     a space-free link in .build-cache\ (a link takes no disk space).

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$buildRoot = $projectRoot
if ($projectRoot -match '\s') { $buildRoot = Join-Path (Split-Path $projectRoot -Qualifier) '\paperloom-build' }
$env:RELEASE_SIGNING_DIR = $projectRoot

# The copy is only ever created by this script; never sync over a folder of yours.
if ($buildRoot -ne $projectRoot) {
  $marker = Join-Path $buildRoot '.paperloom-build-copy'
  if ((Test-Path -LiteralPath $buildRoot) -and -not (Test-Path -LiteralPath $marker)) {
    throw "$buildRoot already exists and wasn't created by this script. Rename it, or move the project to a folder without spaces."
  }
  New-Item -ItemType Directory -Force -Path $buildRoot | Out-Null
  Set-Content -LiteralPath $marker -Encoding ascii -Value 'Generated copy used for native builds. Safe to delete. Edit the original project instead.'
}

# Copies changed files into $buildRoot. Build outputs there are kept, so later builds are quick.
function Sync-BuildCopy {
  if ($buildRoot -eq $projectRoot) { return }
  Write-Host "Syncing the project to $buildRoot ..."

  $quiet = '/NFL', '/NDL', '/NJH', '/NJS', '/NP', '/R:1', '/W:1', '/MT:8'
  $skip = '.git', '.build-cache', '.expo', '.claude', 'android', 'keys', 'node_modules', 'modules\doc-kit\android\build'
  $skipDirs = $skip | ForEach-Object { Join-Path $projectRoot $_; Join-Path $buildRoot $_ }
  robocopy $projectRoot $buildRoot /MIR @quiet /XD @skipDirs /XF 'signing.properties' '.paperloom-build-copy' | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "Could not copy the project to $buildRoot (robocopy $LASTEXITCODE)." }

  # node_modules holds build outputs too: only wipe extras when the lockfile changed.
  $lock = (Get-FileHash -LiteralPath (Join-Path $projectRoot 'package-lock.json')).Hash
  $stamp = Join-Path $buildRoot '.build-cache\lock-hash'
  $same = (Test-Path -LiteralPath $stamp) -and ((Get-Content -LiteralPath $stamp) -eq $lock)
  $mode = if ($same) { '/E' } else { '/MIR' }
  robocopy (Join-Path $projectRoot 'node_modules') (Join-Path $buildRoot 'node_modules') $mode @quiet | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "Could not copy node_modules (robocopy $LASTEXITCODE)." }
  New-Item -ItemType Directory -Force -Path (Split-Path $stamp) | Out-Null
  Set-Content -LiteralPath $stamp -Encoding ascii -Value $lock
  $global:LASTEXITCODE = 0
}

$buildCache = Join-Path $buildRoot '.build-cache'
foreach ($dir in 'gradle', 'tmp', 'npm') {
  New-Item -ItemType Directory -Force -Path (Join-Path $buildCache $dir) | Out-Null
}
if (-not $env:GRADLE_USER_HOME) { $env:GRADLE_USER_HOME = Join-Path $buildCache 'gradle' }
$env:TMP = Join-Path $buildCache 'tmp'
$env:TEMP = $env:TMP
$env:npm_config_cache = Join-Path $buildCache 'npm'

function Find-FirstPath([string[]]$candidates) {
  foreach ($p in $candidates) { if ($p -and (Test-Path -LiteralPath $p)) { return $p } }
  return $null
}

# --- Android SDK -------------------------------------------------------------
$sdk = Find-FirstPath @($env:ANDROID_HOME, $env:ANDROID_SDK_ROOT, "$env:LOCALAPPDATA\Android\Sdk", 'C:\Android\Sdk')
if (-not $sdk) { throw 'Android SDK not found. Install it with Android Studio (SDK Manager), or set ANDROID_HOME.' }

if ($sdk -match '\s') {
  $link = Join-Path $buildCache 'android-sdk'
  if (-not (Test-Path -LiteralPath $link)) {
    # A directory junction needs no admin rights and takes no extra disk space.
    cmd /c mklink /J "$link" "$sdk" | Out-Null
    if (-not (Test-Path -LiteralPath "$link\platform-tools")) { throw "Could not link the Android SDK to $link." }
    Write-Host "Linked Android SDK '$sdk' -> $link (space-free path for the NDK)."
  }
  $sdk = $link
}
$env:ANDROID_HOME = $sdk
$env:ANDROID_SDK_ROOT = $sdk

# Android Studio may write its own (space-containing) SDK path here, which would win over ANDROID_HOME.
$localProps = Join-Path $buildRoot 'android\local.properties'
if (Test-Path -LiteralPath $localProps) {
  Set-Content -LiteralPath $localProps -Encoding ascii -Value ('sdk.dir=' + ($sdk -replace '\\', '\\'))
}

# --- JDK ---------------------------------------------------------------------
# React Native needs JDK 17 or 21. Newer JDKs (e.g. 25, bundled with recent Android
# Studio) print a native-access warning that fails the CMake step of the build.
function Get-JdkMajor([string]$jdkHome) {
  $release = Join-Path $jdkHome 'release'
  if (-not (Test-Path -LiteralPath $release)) { return 0 }
  $line = Select-String -LiteralPath $release -Pattern '^JAVA_VERSION="(\d+)' | Select-Object -First 1
  if ($line) { return [int]$line.Matches[0].Groups[1].Value } else { return 0 }
}

$jdkCandidates = @((Join-Path $buildCache 'jdk-17'), $env:JAVA_HOME) +
  @(Get-ChildItem -Directory -ErrorAction SilentlyContinue -Path @(
    "$env:ProgramFiles\Microsoft\jdk-*",
    "$env:ProgramFiles\Eclipse Adoptium\jdk-*",
    "$env:ProgramFiles\Java\jdk-*"
  ) | Sort-Object Name -Descending | ForEach-Object FullName) +
  @("$env:ProgramFiles\Android\Android Studio\jbr", "$env:LOCALAPPDATA\Programs\Android Studio\jbr")

$jdk = $jdkCandidates |
  Where-Object { $_ -and (Test-Path -LiteralPath "$_\bin\java.exe") -and ((Get-JdkMajor $_) -in 17, 21) } |
  Select-Object -First 1
if (-not $jdk) {
  throw 'JDK 17 not found. Run  npm run setup  to download it into .build-cache.'
}
$env:JAVA_HOME = $jdk

$env:Path = "$jdk\bin;$sdk\platform-tools;$sdk\emulator;$env:Path"
