@echo off
setlocal
cd /d "%~dp0"

echo ==============================================
echo          JARVIS - Android APK Build
echo ==============================================

echo [1/5] Checking Node.js and npm...
where node >nul 2>nul
if errorlevel 1 (echo ERROR: Node.js not found. Install Node.js 22 LTS or newer. & pause & exit /b 1)
where npm >nul 2>nul
if errorlevel 1 (echo ERROR: npm not found. Reinstall Node.js with npm. & pause & exit /b 1)
node --version
npm --version

echo.
echo [2/5] Installing project dependencies. Internet is required...
call npm install
if errorlevel 1 (echo ERROR: npm install failed. Check internet and the error above. & pause & exit /b 1)

echo.
echo [3/5] Building JARVIS web app...
call npm run build
if errorlevel 1 (echo ERROR: Vite build failed. & pause & exit /b 1)

echo.
echo [4/5] Syncing Android project...
call npx cap sync android
if errorlevel 1 (echo ERROR: Capacitor sync failed. & pause & exit /b 1)

echo.
echo [5/5] Checking Java and building Android debug APK...
where java >nul 2>nul
if errorlevel 1 (echo ERROR: Java JDK 17 is required. Install JDK 17 and set JAVA_HOME. & pause & exit /b 1)
java -version
pushd android
call gradlew.bat assembleDebug
if errorlevel 1 (popd & echo ERROR: Android Gradle build failed. Check Java/JDK and Android build error above. & pause & exit /b 1)
popd

if exist "android\app\build\outputs\apk\debug\JARVIS.apk" (
  copy /Y "android\app\build\outputs\apk\debug\JARVIS.apk" "JARVIS.apk" >nul
  copy /Y "android\app\build\outputs\apk\debug\JARVIS.apk" "src\JARVIS.apk" >nul
  echo.
  echo BUILD SUCCESS: %CD%\JARVIS.apk and %CD%\src\JARVIS.apk
) else (
  echo ERROR: Gradle finished but APK file was not found.
  pause
  exit /b 1
)

echo.
echo Install JARVIS.apk on your Android phone and follow VOICE-BACKGROUND-TEST-HI.md.
pause
