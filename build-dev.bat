@echo off
REM Build only the world_host_dev target (8083 dev server binary).
call "C:\Program Files (x86)\Microsoft Visual Studio\BuildTools\VC\Auxiliary\Build\vcvarsall.bat" x64 >nul 2>&1
if errorlevel 1 (
  echo vcvarsall failed
  exit /b 1
)
"C:\Program Files (x86)\Microsoft Visual Studio\BuildTools\Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin\cmake.exe" --build "D:\florrio-world\build\world\native" --target world_host_dev