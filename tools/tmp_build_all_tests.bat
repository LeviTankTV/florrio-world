@echo off
call "C:\Program Files (x86)\Microsoft Visual Studio\BuildTools\VC\Auxiliary\Build\vcvars64.bat" >nul
set "PATH=C:\Program Files (x86)\Microsoft Visual Studio\BuildTools\Common7\IDE\CommonExtensions\Microsoft\CMake\Ninja;%PATH%"
set "CMAKE_EXE=C:\Program Files (x86)\Microsoft Visual Studio\BuildTools\Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin\cmake.exe"
set "CTEST_EXE=C:\Program Files (x86)\Microsoft Visual Studio\BuildTools\Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin\ctest.exe"
"%CMAKE_EXE%" --build D:\florrio-world\build\world\native --target world_core_test world_simulation_test world_catalog_test world_wire_test world_store_test world_passkey_test world_session_test world_world_session_test world_world_test world_ecology_test world_combat_test world_talents_test world_behavior_test world_petal_recording_test world_desert_physics_test world_attraction2_test world_recording_combat_test world_ocean_jungle_behavior_test world_sewers_behavior_test world_continuity_test world_transfer_test world_route_session_test world_spatial_constraints_test world_layering_test
if errorlevel 1 exit /b 1
"%CTEST_EXE%" --test-dir D:\florrio-world\build\world\native --output-on-failure