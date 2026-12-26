@echo off
cd /d "%~dp0"
python -c "import pygame, moderngl, numpy" 2>nul || python -m pip install --user -r requirements.txt
python void.py
if errorlevel 1 pause
