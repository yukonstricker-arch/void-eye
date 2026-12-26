"""VOID: a red ASCII eye that follows your mouse.

    python void.py

Press F1 in the window to see the controls.
"""

import math
import os
import random
import time
from pathlib import Path

os.environ.setdefault("PYGAME_HIDE_SUPPORT_PROMPT", "1")

import moderngl
import numpy as np
import pygame

import autopilot

HERE = Path(__file__).parent
WINDOW_SIZE = (1278, 871)
IDLE_SECONDS = 6  # autopilot comes back after this long

RED = (255, 30, 18)
BONE = (238, 226, 205)
GREY = (215, 195, 185)

CHARACTERS = " .-~:;^+=r7ivcxs?1zj2t3e5ay69$08&%#@"
MODES = ["COLOR ASCII", "MONO ASCII", "BLOCKS", "RAW"]
PALETTES = [
    ("BONE", None),  # None keeps the original colors
    ("TOXIC", (0.35, 1.0, 0.25)),
    ("ICE", (0.35, 0.8, 1.0)),
    ("AMBER", (1.0, 0.65, 0.15)),
    ("VIOLET", (0.75, 0.35, 1.0)),
]

HELP = [
    ("MOUSE", "the eye follows you"),
    ("HOLD LEFT", "glow"),
    ("HOLD RIGHT", "demon mode (or SPACE)"),
    ("B", "blink"),
    ("A", "autopilot on / off"),
    ("M", "change mode"),
    ("P", "change palette"),
    ("[  ]", "sensitivity"),
    ("-  =", "density"),
    ("H", "hide text"),
    ("F11", "full screen"),
    ("S", "save a picture"),
    ("ESC", "quit"),
]


def clamp(value, low, high):
    return max(low, min(high, value))


def ease(current, target, speed, dt):
    """Move towards target, same speed at any frame rate."""
    return current + (target - current) * (1 - math.exp(-dt * speed))


class Eye:
    """Everything about the eye that changes over time."""

    def __init__(self):
        self.gaze = (0.0, 0.0)
        self.pointer = (0.0, 0.0)
        self.pupil = 0.133
        self.glow = 0.0
        self.demon = 0.0
        self.lid = 1.0
        self.status = "STARING"
        self.blinked_at = -10.0
        self.next_blink = 4.0

    def follow_loop(self, t):
        x, y, self.pupil = autopilot.sample(autopilot.GAZE, t)
        self.gaze = (x, y)
        self.glow = autopilot.sample(autopilot.GLOW, t)[0]
        self.demon = autopilot.sample(autopilot.DEMON, t)[0]
        self.lid = autopilot.sample(autopilot.LID, t)[0]

        # The pointer runs a little ahead so the eye looks like it's chasing it.
        ahead_x, ahead_y, _ = autopilot.sample(autopilot.GAZE, t + 0.16)
        self.pointer = (
            ahead_x + 0.02 * math.sin(t * 0.9),
            ahead_y + 0.003 - 0.03 * math.cos(t * 0.5),
        )

        if t < 0.5 or t > 14.6:
            self.status = "STARING"
        elif 7.8 < t < 11.15:
            self.status = "DISTORTED"
        elif self.glow > 0.02:
            self.status = f"GLOW {self.glow:.0%}"
        else:
            self.status = "TRACKING"

    def follow_mouse(self, pointer, sensitivity, glowing, demon, now, dt):
        self.pointer = pointer
        target_x = clamp(pointer[0] * 0.42 * sensitivity, -0.185, 0.2)
        target_y = clamp(pointer[1] * 0.25 * sensitivity, -0.075, 0.08)
        self.gaze = (
            ease(self.gaze[0], target_x, 11, dt),
            ease(self.gaze[1], target_y, 11, dt),
        )

        self.glow = ease(self.glow, float(glowing), 1.8 if glowing else 4, dt)
        self.demon = ease(self.demon, float(demon), 7, dt)

        # The pupil shrinks when the mouse is far away.
        distance = math.dist(pointer, self.gaze)
        self.pupil = ease(self.pupil, 0.133 - 0.06 * min(distance / 0.6, 1), 4, dt)

        if now > self.next_blink and self.demon < 0.3:
            self.blink(now)
        self.lid = self.blink_position(now - self.blinked_at)

        if self.demon > 0.3:
            self.status = "DISTORTED"
        elif self.glow > 0.03:
            self.status = f"GLOW {self.glow:.0%}"
        else:
            self.status = "TRACKING" if distance > 0.1 else "STARING"

    def blink(self, now):
        self.blinked_at = now
        self.next_blink = now + random.uniform(3, 7)

    @staticmethod
    def blink_position(elapsed):
        if elapsed < 0.2:  # shuts fast
            return max(0.0, 1 - elapsed / 0.12)
        return min(1.0, (elapsed - 0.2) / 0.35)  # opens slower


class App:
    def __init__(self, hidden=False):
        pygame.init()
        self.size = WINDOW_SIZE
        self.open_window(hidden)

        self.gl = moderngl.create_context()
        # One big triangle that covers the whole window.
        self.triangle = self.gl.buffer(np.array([-1, -1, 3, -1, -1, 3], "f4").tobytes())
        self.eye_pass = self.load_shader("eye")
        self.ascii_pass = self.load_shader("ascii")
        self.hud_pass = self.load_shader("hud")

        self.font = pygame.font.SysFont("consolas", 16, bold=True)
        self.small_font = pygame.font.SysFont("consolas", 14, bold=True)

        self.eye = Eye()
        self.autopilot = True
        self.autopilot_locked = False  # True when turned on with A, so the mouse can't stop it
        self.loop_time = 0.0
        self.clock = 0.0
        self.last_input = 0.0

        self.mode = 0
        self.palette = 0
        self.sensitivity = 1.0
        self.density = 92  # rows of text
        self.fps = 0
        self.show_text = True
        self.show_help = False

        self.eye_texture = None
        self.hud_texture = None
        self.hud_content = None
        self.build_grid()

    # ---- setup

    def open_window(self, hidden):
        pygame.display.gl_set_attribute(pygame.GL_CONTEXT_MAJOR_VERSION, 3)
        pygame.display.gl_set_attribute(pygame.GL_CONTEXT_MINOR_VERSION, 3)
        pygame.display.gl_set_attribute(pygame.GL_CONTEXT_PROFILE_MASK, pygame.GL_CONTEXT_PROFILE_CORE)
        pygame.display.set_caption("VOID \u2014 Interactive Art Engine")

        flags = pygame.OPENGL | pygame.DOUBLEBUF | pygame.RESIZABLE
        if hidden:
            flags |= pygame.HIDDEN
        try:
            pygame.display.set_mode(self.size, flags, vsync=1)
        except pygame.error:  # some drivers refuse vsync
            pygame.display.set_mode(self.size, flags)

    def load_shader(self, name):
        folder = HERE / "shaders"
        program = self.gl.program(
            vertex_shader=(folder / "fullscreen.vert").read_text(),
            fragment_shader=(folder / f"{name}.frag").read_text(),
        )
        return self.gl.vertex_array(program, [(self.triangle, "2f", "corner")])

    def build_grid(self):
        """Work out how many characters fit. Runs again on resize or density change."""
        width, height = self.size
        cell_height = height / self.density
        self.grid = (max(20, round(width / (cell_height * 0.5))), self.density)

        if self.eye_texture:
            self.eye_buffer.release()
            self.eye_texture.release()
            self.glyphs.release()

        nearest = (moderngl.NEAREST, moderngl.NEAREST)
        self.eye_texture = self.gl.texture(self.grid, 4, dtype="f2")
        self.eye_texture.filter = nearest
        self.eye_buffer = self.gl.framebuffer([self.eye_texture])

        strip = self.draw_glyphs(max(3, round(width / self.grid[0])), max(5, round(cell_height)))
        self.glyphs = self.gl.texture((strip.shape[1], strip.shape[0]), 1, strip.tobytes(), alignment=1)
        self.glyphs.filter = nearest

    @staticmethod
    def draw_glyphs(width, height):
        """All characters side by side, sorted from emptiest to fullest."""
        font = pygame.font.SysFont("consolas", 64, bold=True)
        images = []
        for character in CHARACTERS:
            text = font.render(character, True, "white")
            canvas = pygame.Surface(font.size(character))
            canvas.blit(text, (0, 0))
            cropped = canvas.subsurface((0, 8, canvas.get_width(), canvas.get_height() - 16))
            small = pygame.transform.smoothscale(cropped, (width, height))
            images.append(pygame.surfarray.array3d(small)[..., 0].T)
        images.sort(key=lambda image: image.mean())
        return np.hstack(images).astype("u1")

    # ---- drawing

    def draw(self, target):
        width, height = self.size
        eye = self.eye

        self.eye_buffer.use()
        program = self.eye_pass.program
        program["grid"] = self.grid
        program["aspect"] = width / height
        program["time"] = self.loop_time if self.autopilot else self.clock % 600
        for name in ("gaze", "pointer", "pupil", "lid", "glow", "demon"):
            program[name] = getattr(eye, name)
        self.eye_pass.render()

        target.use()
        self.eye_texture.use(0)
        self.glyphs.use(1)
        tint = PALETTES[self.palette][1]
        program = self.ascii_pass.program
        program["eye"] = 0
        program["glyphs"] = 1
        program["glyph_count"] = len(CHARACTERS)
        program["resolution"] = self.size
        program["grid"] = self.grid
        program["mode"] = self.mode
        program["use_tint"] = tint is not None
        program["tint"] = tint or (1.0, 1.0, 1.0)
        self.ascii_pass.render()

        if self.show_text:
            self.update_hud()
            self.hud_texture.use(0)
            self.hud_pass.program["hud"] = 0
            self.hud_pass.program["resolution"] = self.size
            self.gl.enable(moderngl.BLEND)
            self.hud_pass.render()
            self.gl.disable(moderngl.BLEND)

    def update_hud(self):
        width, height = self.size
        size_text = f"{self.fps} FPS   {width}x{height}"
        control_text = "AUTOPILOT" if self.autopilot else "MANUAL"
        settings_text = (
            f"MODE {MODES[self.mode]}   PALETTE {PALETTES[self.palette][0]}   "
            f"SENS {self.sensitivity:.2f}   DENSITY {self.density}   F1 HELP"
        )

        # Text is slow to draw, so only do it when something changed.
        content = (self.eye.status, size_text, control_text, settings_text, self.show_help)
        if content == self.hud_content:
            return
        self.hud_content = content

        surface = pygame.Surface(self.size, pygame.SRCALPHA)
        surface.blit(self.font.render("VOID", True, RED), (24, 28))
        surface.blit(self.font.render("01", True, BONE), (80, 28))
        surface.blit(self.font.render("CRIMSON EYE", True, BONE), (116, 28))
        surface.blit(self.small_font.render(self.eye.status, True, RED), (80, 49))

        image = self.small_font.render(size_text, True, GREY)
        surface.blit(image, (width - 20 - image.get_width(), 23))
        image = self.font.render(control_text, True, RED)
        surface.blit(image, (width - 20 - image.get_width(), 43))
        surface.blit(self.small_font.render(settings_text, True, GREY), (24, height - 33))

        if self.show_help:
            self.draw_help(surface)

        if self.hud_texture is None or self.hud_texture.size != self.size:
            if self.hud_texture:
                self.hud_texture.release()
            self.hud_texture = self.gl.texture(self.size, 4)
        self.hud_texture.write(pygame.image.tobytes(surface, "RGBA"))

    def draw_help(self, surface):
        box = pygame.Rect(0, 0, 440, 66 + 21 * len(HELP))
        box.center = surface.get_rect().center
        pygame.draw.rect(surface, (8, 6, 6, 235), box)
        pygame.draw.rect(surface, RED, box, 1)

        surface.blit(self.font.render("VOID CONTROLS", True, RED), (box.x + 24, box.y + 14))
        y = box.y + 56
        for key, action in HELP:
            surface.blit(self.font.render(key, True, BONE), (box.x + 24, y))
            surface.blit(self.font.render(action, True, BONE), (box.x + 150, y))
            y += 21

    def save_picture(self, path):
        buffer = self.gl.simple_framebuffer(self.size)
        self.draw(buffer)
        pixels = buffer.read(components=3, alignment=1)
        image = pygame.image.frombytes(pixels, self.size, "RGB", True)
        pygame.image.save(image, str(path))
        buffer.release()

    # ---- input

    def take_control(self):
        self.last_input = self.clock
        self.autopilot = False
        self.autopilot_locked = False

    def handle_event(self, event):
        """Returns False when it's time to quit."""
        if event.type == pygame.QUIT:
            return False
        if event.type == pygame.VIDEORESIZE and event.w > 50 and event.h > 50:
            self.size = (event.w, event.h)
            self.build_grid()
        elif event.type == pygame.KEYDOWN:
            return self.handle_key(event.key)
        elif event.type == pygame.MOUSEBUTTONDOWN and not self.autopilot_locked:
            self.take_control()
        elif event.type == pygame.MOUSEMOTION and not self.autopilot_locked:
            # Windows sends a fake mouse move at startup, ignore it.
            moved = abs(event.rel[0]) + abs(event.rel[1])
            if moved > 2 and self.clock > 0.8:
                self.take_control()
        return True

    def handle_key(self, key):
        if key == pygame.K_ESCAPE:
            return False
        if key == pygame.K_a:
            self.autopilot = not self.autopilot
            self.autopilot_locked = self.autopilot
            self.last_input = self.clock
        elif key == pygame.K_b:
            self.take_control()
            self.eye.blink(self.clock)
        elif key == pygame.K_SPACE:
            self.take_control()
        elif key == pygame.K_m:
            self.mode = (self.mode + 1) % len(MODES)
        elif key == pygame.K_p:
            self.palette = (self.palette + 1) % len(PALETTES)
        elif key == pygame.K_LEFTBRACKET:
            self.sensitivity = max(0.25, self.sensitivity - 0.25)
        elif key == pygame.K_RIGHTBRACKET:
            self.sensitivity = min(3.0, self.sensitivity + 0.25)
        elif key == pygame.K_MINUS:
            self.density = max(30, self.density - 4)
            self.build_grid()
        elif key == pygame.K_EQUALS:
            self.density = min(180, self.density + 4)
            self.build_grid()
        elif key == pygame.K_h:
            self.show_text = not self.show_text
        elif key == pygame.K_F1:
            self.show_help = not self.show_help
        elif key == pygame.K_s:
            self.save_picture(HERE / f"void_{int(time.time())}.png")
        elif key == pygame.K_F11:
            pygame.display.toggle_fullscreen()
            self.size = pygame.display.get_window_size()
            self.build_grid()
        return True

    # ---- main loop

    def update(self, dt):
        self.clock += dt
        left, _, right = pygame.mouse.get_pressed()
        demon = right or pygame.key.get_pressed()[pygame.K_SPACE]

        if left or demon:
            self.last_input = self.clock
        if not self.autopilot and self.clock - self.last_input > IDLE_SECONDS:
            self.autopilot = True
            self.loop_time = 0.0

        if self.autopilot:
            self.loop_time = (self.loop_time + dt) % autopilot.LOOP_LENGTH
            self.eye.follow_loop(self.loop_time)
        else:
            width, height = self.size
            x, y = pygame.mouse.get_pos()
            pointer = ((x / width - 0.5) * width / height, 0.5 - y / height)
            self.eye.follow_mouse(pointer, self.sensitivity, left, demon, self.clock, dt)

    def run(self):
        last_frame = last_count = time.perf_counter()
        frames = 0
        running = True
        while running:
            for event in pygame.event.get():
                running = running and self.handle_event(event)

            now = time.perf_counter()
            self.update(min(now - last_frame, 0.1))
            last_frame = now

            self.draw(self.gl.screen)
            pygame.display.flip()

            frames += 1
            if now - last_count >= 0.5:
                self.fps = round(frames / (now - last_count))
                frames = 0
                last_count = now
        pygame.quit()


if __name__ == "__main__":
    App().run()
