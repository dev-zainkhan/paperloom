# Builds a release for Google Play (.aab) or an APK to install on a phone.
#
#   npm run build:aab   signed bundle to upload to Play Console (needs your upload key)
#   npm run build:apk   release APK for a real phone
#
# The finished file is copied to release\ in the project.
param(
  [ValidateSet('aab', 'apk')]
  [string]$Target = 'aab',
  # Comma-separated CPU types. An emulator needs x86_64; real phones need the ARM ones.
  [string]$Abi = ''
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'env.ps1')
Set-Location $projectRoot

if (-not (Test-Path -LiteralPath 'node_modules\expo')) { throw 'Run npm install first.' }

$hasUploadKey = Test-Path -LiteralPath 'signing.properties'
if ($Target -eq 'aab' -and -not $hasUploadKey) {
  throw 'No upload key yet. Run  npm run create-upload-key  first (see docs/RELEASE.md, step 1).'
}

Sync-BuildCopy
Set-Location $buildRoot

# Regenerate the native project so it matches app.config.ts (version, package, plugins).
npx expo prebuild --platform android --no-install
if ($LASTEXITCODE) { exit $LASTEXITCODE }

$gradleArgs = @($(if ($Target -eq 'aab') { 'bundleRelease' } else { 'assembleRelease' }))
if ($Target -eq 'apk') {
  # Test builds skip Android's slow lint pass over every library; store bundles keep it.
  foreach ($task in 'lintVitalAnalyzeRelease', 'lintVitalReportRelease', 'lintVitalRelease') { $gradleArgs += '-x', $task }
}
if ($Abi) { $gradleArgs += "-PreactNativeArchitectures=$Abi" }
Push-Location android
try {
  .\gradlew.bat @gradleArgs --no-daemon
  if ($LASTEXITCODE) { exit $LASTEXITCODE }
}
finally {
  Pop-Location
}

$built = if ($Target -eq 'aab') {
  'android\app\build\outputs\bundle\release\app-release.aab'
} else {
  'android\app\build\outputs\apk\release\app-release.apk'
}
$version = (Select-String -LiteralPath 'app.config.ts' -Pattern "^\s*version: '([^']+)'").Matches[0].Groups[1].Value
$outDir = Join-Path $projectRoot 'release'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$out = Join-Path $outDir "Paperloom-$version.$Target"
Copy-Item -LiteralPath $built -Destination $out -Force
Write-Host ''
Write-Host "Built: $out"
if (-not $hasUploadKey) { Write-Host 'Signed with the DEBUG key (fine for testing, not for Play Console).' }
