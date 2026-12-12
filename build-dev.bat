@echo off
call "C:\Program Files (x86)\Microsoft Visual Studio\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
if errorlevel 1 exit /b 1
set "PATH=C:\Program Files (x86)\Microsoft Visual Studio\BuildTools\Common7\IDE\CommonExtensions\Microsoft\CMake\Ninja;%PATH%"
set "VCPKG_DISABLE_METRICS=1"
set "CMAKE_EXE=C:\Program Files (x86)\Microsoft Visual Studio\BuildTools\Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin\cmake.exe"
"%CMAKE_EXE%" -S D:\florrio-world -B D:\florrio-world\build\world\native -G Ninja -DCMAKE_BUILD_TYPE=Release -DCMAKE_TOOLCHAIN_FILE=D:\vcpkg\scripts\buildsystems\vcpkg.cmake -DVCPKG_TARGET_TRIPLET=x64-windows
if errorlevel 1 exit /b 1
"%CMAKE_EXE%" --build D:\florrio-world\build\world\native --target world_host world_host_dev
exit /b %ERRORLEVEL%