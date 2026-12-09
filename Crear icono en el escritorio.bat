@echo off
chcp 65001 >nul
title Classroom Empires - desktop shortcut
cd /d "%~dp0"
powershell -NoProfile -Command ^
  "$d = [Environment]::GetFolderPath('Desktop'); $w = New-Object -ComObject WScript.Shell; $here = (Get-Location).Path;" ^
  "$s = $w.CreateShortcut((Join-Path $d 'Classroom Empires.lnk')); $s.TargetPath = (Join-Path $here 'Classroom Empires.bat'); $s.WorkingDirectory = $here;" ^
  "$s.IconLocation = (Join-Path $here 'tools\icon\classroom-empires.ico') + ',0'; $s.Description = 'Classroom Empires Online'; $s.Save()"
if errorlevel 1 (
  echo Could not create the shortcut. Open Classroom Empires.bat directly.
) else (
  echo Classroom Empires is on the desktop.
)
pause
