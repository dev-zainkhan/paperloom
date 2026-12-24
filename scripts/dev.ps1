# Daily development: boots the emulator if needed, then runs the app with live reload.
#
#   npm run dev            start coding (edits to .ts/.tsx files appear instantly)
#   npm run dev:rebuild    after adding a package, changing app.config.ts, or a native error
param(
  [switch]$Rebuild,
  [string]$Avd
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'env.ps1')
Set-Location $projectRoot

$package = 'com.zainkhan.pdfimagesscanner'
# Local development needs no Expo servers; skipping their version checks avoids hangs on slow networks.
$env:EXPO_OFFLINE = '1'

if (-not (Test-Path -LiteralPath 'node_modules\expo')) {
  Write-Host 'Installing npm packages...'
  npm install
  if ($LASTEXITCODE) { exit $LASTEXITCODE }
}

function Test-DeviceOnline {
  [bool](adb devices | Select-String "`tdevice$")
}

if (-not (Test-DeviceOnline)) {
  if (-not $Avd) {
    $Avd = emulator -list-avds | Where-Object { $_ -and $_ -notmatch '^(INFO|WARNING|ERROR)' } | Select-Object -First 1
  }
  if (-not $Avd) { throw 'No emulator found. Create one in Android Studio > Device Manager.' }
  Write-Host "Starting emulator '$Avd'..."
  Start-Process -FilePath (Join-Path $env:ANDROID_HOME 'emulator\emulator.exe') -ArgumentList @('-avd', $Avd)
  adb wait-for-device
  while ((adb shell getprop sys.boot_completed 2>$null) -ne '1') { Start-Sleep -Seconds 2 }
  Write-Host 'Emulator is ready.'
}

$installed = [bool](adb shell pm list packages $package | Select-String $package)
if ($Rebuild -or -not $installed) {
  # Compile and install the native app (the first build takes several minutes).
  Sync-BuildCopy
  Push-Location $buildRoot
  try {
    npx expo prebuild --platform android --no-install
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    $abi = (adb shell getprop ro.product.cpu.abi).Trim()
    Set-Location android
    .\gradlew.bat installDebug "-PreactNativeArchitectures=$abi"
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
  }
  finally {
    Pop-Location
  }
}
# Start Metro here and open the app with live reload. The link is given explicitly because
# Expo would otherwise take it from an android\ folder left over from an older build.
npx expo start --dev-client --android --scheme 'exp+paperloom'
