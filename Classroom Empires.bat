@echo off
chcp 65001 >nul
title Classroom Empires
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js LTS, then open Classroom Empires again.
  pause
  exit /b 1
)
node --import tsx scripts/desktop-online.mjs %*
if errorlevel 1 pause
