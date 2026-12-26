# VOID

A red ASCII eye that watches your mouse. Python for the window, a shader for the eye.

![The eye](screenshot.png)

## Run it

You need Python 3.10 or newer and a graphics card with OpenGL 3.3.

```
pip install -r requirements.txt
python void.py
```

On Windows you can just double click `Run VOID.bat`.

## Controls

| Input | Action |
| --- | --- |
| Mouse | the eye follows you |
| Hold left click | glow |
| Hold right click or Space | demon mode |
| B | blink |
| A | autopilot on / off |
| M / P | change mode / palette |
| [ ] | sensitivity |
| - = | density |
| H | hide text |
| F11 | full screen |
| S | save a picture |
| Esc | quit |

Leave it alone for 6 seconds and autopilot takes over.

## How it works

1. `shaders/eye.frag` draws the eye very small, one pixel per character.
2. `shaders/ascii.frag` swaps every pixel for a letter. Brighter pixels get letters with more ink.
3. `autopilot.py` holds the keyframes for the loop. Edit those to make your own.

## Credit

Remake of an eye I saw in [a TikTok by @dexx.tech](https://www.tiktok.com/@dexx.tech/video/7721436383604247839).
I didn't have the original code, so this is written from scratch based on the video.
