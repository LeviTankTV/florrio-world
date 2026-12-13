@echo off
REM Incremental build helper for Honey Garden work.
REM Usage: build-hg.bat [target]
call "C:\Program Files (x86)\Microsoft Visual Studio\BuildTools\VC\Auxiliary\Build\vcvarsall.bat" x64 >nul 2>&1
if errorlevel 1 (
  echo [build-hg] vcvarsall failed
  exit /b 1
)
"C:\Program Files (x86)\Microsoft Visual Studio\BuildTools\Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin\cmake.exe" --build "D:\florrio-world\build\world\native" -- %*