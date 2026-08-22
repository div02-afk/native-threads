@echo off
where clang.exe >nul 2>nul
if %ERRORLEVEL% EQU 0 (
    clang.exe %*
) else (
    gcc.exe %*
)
