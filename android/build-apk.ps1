# Build script for bunnyjellycat Android WebView APK
# Requires: JDK 17+ (javac, keytool) and Android SDK (platforms;android-35 & build-tools;35.0.0)
param(
    [string]$OutputPath = "$env:USERPROFILE\Downloads\bunnyjellycat.apk",
    [string]$SdkRoot = $(if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { "$env:LOCALAPPDATA\Android\Sdk" }),
    [string]$BuildToolsVersion = "35.0.0",
    [string]$PlatformVersion = "android-35"
)

$ErrorActionPreference = 'Stop'

# Auto-fix JAVA_HOME if unset or pointing to a stale directory (d8.bat / apksigner.bat rely on it)
if (-not $env:JAVA_HOME -or -not (Test-Path (Join-Path $env:JAVA_HOME 'bin\java.exe'))) {
    $javaCmd = Get-Command java -ErrorAction Stop
    $env:JAVA_HOME = Split-Path -Parent (Split-Path -Parent $javaCmd.Source)
}

$androidDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$buildDir   = Join-Path $androidDir 'build'
$resCompiled = Join-Path $buildDir 'res-compiled'
$genDir     = Join-Path $buildDir 'gen'
$classesDir = Join-Path $buildDir 'classes'
$dexDir     = Join-Path $buildDir 'dex'
$keystoreDir = Join-Path $androidDir 'keystore'
$keystorePath = Join-Path $keystoreDir 'bunnyjellycat-release.jks'

$platformJar = Join-Path $SdkRoot "platforms\$PlatformVersion\android.jar"
$btDir       = Join-Path $SdkRoot "build-tools\$BuildToolsVersion"
$aapt2       = Join-Path $btDir 'aapt2.exe'
$d8          = Join-Path $btDir 'd8.bat'
$zipalign    = Join-Path $btDir 'zipalign.exe'
$apksigner   = Join-Path $btDir 'apksigner.bat'

foreach ($tool in @($platformJar, $aapt2, $d8, $zipalign, $apksigner)) {
    if (-not (Test-Path $tool)) {
        throw "Missing Android SDK artifact: $tool"
    }
}

# Clean build directory
if (Test-Path $buildDir) { Remove-Item -Recurse -Force $buildDir }
New-Item -ItemType Directory -Force -Path $resCompiled, $genDir, $classesDir, $dexDir, $keystoreDir | Out-Null

# 1. Generate persistent signing keystore if not present (gitignored)
if (-not (Test-Path $keystorePath)) {
    Write-Output '[1/6] Generating release keystore...'
    & keytool -genkeypair `
        -keystore $keystorePath `
        -storepass 'bunnyjellycat-keystore' `
        -keypass 'bunnyjellycat-keystore' `
        -alias 'bunnyjellycat' `
        -keyalg RSA -keysize 2048 -validity 10000 `
        -dname 'CN=bunnyjellycat, OU=Dashboard, O=bunnyjellycat, L=Jakarta, S=JK, C=ID'
    if ($LASTEXITCODE -ne 0) { throw "keytool failed with $LASTEXITCODE" }
} else {
    Write-Output '[1/6] Reusing existing release keystore...'
}

# 2. Compile Android resources with aapt2
Write-Output '[2/6] Compiling resources (aapt2 compile)...'
$resDir = Join-Path $androidDir 'res'
$compiledResZip = Join-Path $resCompiled 'res.zip'
& $aapt2 compile --dir $resDir -o $compiledResZip
if ($LASTEXITCODE -ne 0) { throw "aapt2 compile failed with $LASTEXITCODE" }

# 3. Link resources + manifest -> unsigned APK + R.java
Write-Output '[3/6] Linking APK & generating R.java (aapt2 link)...'
$manifest = Join-Path $androidDir 'AndroidManifest.xml'
$unalignedApk = Join-Path $buildDir 'bunnyjellycat-unaligned.apk'
& $aapt2 link `
    -I $platformJar `
    --manifest $manifest `
    --java $genDir `
    --min-sdk-version 26 `
    --target-sdk-version 35 `
    --version-code 1 `
    --version-name '1.0.0' `
    -o $unalignedApk `
    $compiledResZip
if ($LASTEXITCODE -ne 0) { throw "aapt2 link failed with $LASTEXITCODE" }

# 4. Compile Java sources -> .class -> classes.dex
Write-Output '[4/6] Compiling Java & dexing (javac + d8)...'
$javaSources = @()
$javaSources += Get-ChildItem -Path (Join-Path $androidDir 'src') -Recurse -Filter '*.java' | Select-Object -ExpandProperty FullName
$javaSources += Get-ChildItem -Path $genDir -Recurse -Filter '*.java' | Select-Object -ExpandProperty FullName

& javac --release 17 -encoding UTF-8 -cp $platformJar -d $classesDir @javaSources
if ($LASTEXITCODE -ne 0) { throw "javac failed with $LASTEXITCODE" }

$classFiles = Get-ChildItem -Path $classesDir -Recurse -Filter '*.class' | Select-Object -ExpandProperty FullName
& $d8 --release --min-api 26 --lib $platformJar --output $dexDir @classFiles
if ($LASTEXITCODE -ne 0) { throw "d8 failed with $LASTEXITCODE" }

# Inject classes.dex into APK (standard zip update via .NET ZipArchive)
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$dexPath = Join-Path $dexDir 'classes.dex'
$zip = [System.IO.Compression.ZipFile]::Open($unalignedApk, [System.IO.Compression.ZipArchiveMode]::Update)
try {
    $existing = $zip.GetEntry('classes.dex')
    if ($existing) { $existing.Delete() }
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $dexPath, 'classes.dex', [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
} finally {
    $zip.Dispose()
}

# 5. Zipalign
Write-Output '[5/6] Aligning APK (zipalign)...'
$alignedApk = Join-Path $buildDir 'bunnyjellycat-aligned.apk'
& $zipalign -f -p 4 $unalignedApk $alignedApk
if ($LASTEXITCODE -ne 0) { throw "zipalign failed with $LASTEXITCODE" }

# 6. Sign & verify
Write-Output '[6/6] Signing & verifying APK (apksigner)...'
$signedApk = Join-Path $buildDir 'bunnyjellycat.apk'
& $apksigner sign `
    --ks $keystorePath `
    --ks-key-alias 'bunnyjellycat' `
    --ks-pass 'pass:bunnyjellycat-keystore' `
    --key-pass 'pass:bunnyjellycat-keystore' `
    --out $signedApk `
    $alignedApk
if ($LASTEXITCODE -ne 0) { throw "apksigner sign failed with $LASTEXITCODE" }

& $apksigner verify --verbose $signedApk
if ($LASTEXITCODE -ne 0) { throw "apksigner verify failed with $LASTEXITCODE" }

# Copy to requested output path
$outDir = Split-Path -Parent $OutputPath
if ($outDir -and -not (Test-Path $outDir)) {
    New-Item -ItemType Directory -Force -Path $outDir | Out-Null
}
Copy-Item -Force $signedApk $OutputPath

$sizeKb = [Math]::Round((Get-Item $OutputPath).Length / 1024, 1)
Write-Output "APK_READY=$OutputPath ($sizeKb KB)"
