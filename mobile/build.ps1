param([switch]$InitializeKey)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
function Assert-BuildStep {
    if ($LASTEXITCODE -ne 0) { throw "Build failed with exit code $LASTEXITCODE" }
}
$localJdk = Get-ChildItem "$root/.build-tools/jdk-21*" -Directory -ErrorAction SilentlyContinue | Select-Object -First 1
if ($localJdk) { $env:JAVA_HOME = $localJdk.FullName }
if (!$env:ANDROID_HOME) { $env:ANDROID_HOME = "$env:LOCALAPPDATA/Android/Sdk" }
$tools = "$env:ANDROID_HOME/build-tools/36.0.0"
$java = "$env:JAVA_HOME/bin/java.exe"
$signer = "$tools/lib/apksigner.jar"
$private = "$env:USERPROFILE/.bhagirathi-signing"
$key = "$private/release.p12"
$password = "$private/password.txt"
$out = "$PSScriptRoot/release"
Push-Location "$root/frontend"
try {
    if ($InitializeKey) {
        if ((Test-Path $key) -or (Test-Path $password)) { throw 'Signing files already exist.' }
        New-Item -ItemType Directory -Force $private | Out-Null
        $bytes = New-Object byte[] 32
        $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
        $rng.GetBytes($bytes)
        $rng.Dispose()
        [IO.File]::WriteAllText($password, [Convert]::ToBase64String($bytes))
        & "$env:JAVA_HOME/bin/keytool.exe" -genkeypair -keystore $key -storetype PKCS12 -storepass:file $password -alias bhagirathi -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=Bhagirathi"
        Assert-BuildStep
    }
    if (!(Test-Path $key) -or !(Test-Path $password)) { throw "Restore the signing files in $private. For a brand new app only, use -InitializeKey." }
    & npm.cmd run build
    Assert-BuildStep
    & .\node_modules\.bin\cap.cmd sync android
    Assert-BuildStep
    Set-Location android
    & .\gradlew.bat :app:assembleRelease --max-workers=3 --console=plain
    Assert-BuildStep
    New-Item -ItemType Directory -Force $out | Out-Null
    $unsigned = 'app/build/outputs/apk/release/app-release-unsigned.apk'
    & "$tools/zipalign.exe" -f -P 16 4 $unsigned "app/build/aligned.apk"
    Assert-BuildStep
    & $java -jar $signer sign --ks $key --ks-pass "file:$password" --v4-signing-enabled false --out "app/build/signed.apk" "app/build/aligned.apk"
    Assert-BuildStep
    & $java -jar $signer verify --verbose --print-certs "app/build/signed.apk"
    Assert-BuildStep
    Move-Item -LiteralPath "app/build/signed.apk" -Destination "$out/Bhagirathi.apk" -Force
    New-Item -ItemType Directory -Force "$root/frontend/dist/downloads" | Out-Null
    Copy-Item -LiteralPath "$out/Bhagirathi.apk" -Destination "$root/frontend/dist/downloads/Bhagirathi.apk" -Force
    Get-FileHash "$out/Bhagirathi.apk"
} finally {
    Pop-Location
}
