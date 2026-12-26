#version 330
// Draws the eye. Every pixel here ends up as one character on screen.
// rgb is the color, alpha is the brightness (used to pick the character).
//
// Coordinates: (0, 0) is the middle of the window, y goes from -0.5 to 0.5.

out vec4 result;

uniform vec2 grid;        // columns, rows
uniform float aspect;
uniform float time;
uniform vec2 gaze;        // center of the iris
uniform vec2 pointer;
uniform float pupil;      // radius
uniform float lid;        // 0 closed, 1 open, a bit over 1 is wide open
uniform float glow;       // 0 to 1
uniform float demon;      // 0 to 1

// Corners of the eye. The right one sits slightly higher.
const vec2 LEFT = vec2(-0.557, -0.068);
const vec2 RIGHT = vec2(0.518, 0.036);

// ---------------------------------------------------------------- helpers

float rand(float n) {
    return fract(sin(n * 127.1) * 43758.5453);
}

float rand(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
}

float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float bottom = mix(rand(i), rand(i + vec2(1, 0)), f.x);
    float top = mix(rand(i + vec2(0, 1)), rand(i + vec2(1, 1)), f.x);
    return mix(bottom, top, f.y);
}

// A few layers of noise on top of each other.
float clouds(vec2 p) {
    float sum = 0.0;
    float size = 0.5;
    for (int i = 0; i < 4; i++) {
        sum += size * noise(p);
        p = p * 2.03 + 17.7;
        size *= 0.5;
    }
    return sum;
}

// Like smoothstep, but also works backwards (from > to).
float fade(float from, float to, float x) {
    float t = clamp((x - from) / (to - from), 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
}

// Dusty red -> red -> orange -> bone.
vec3 palette(float light) {
    vec3 c = mix(vec3(0.36, 0.15, 0.15), vec3(0.66, 0.13, 0.11), fade(0.08, 0.24, light));
    c = mix(c, vec3(0.95, 0.075, 0.04), fade(0.22, 0.38, light));
    c = mix(c, vec3(1.00, 0.11, 0.05), fade(0.40, 0.58, light));
    c = mix(c, vec3(1.00, 0.47, 0.18), fade(0.60, 0.76, light));
    c = mix(c, vec3(0.98, 0.75, 0.42), fade(0.76, 0.90, light));
    return mix(c, vec3(1.00, 0.90, 0.64), fade(0.90, 1.00, light));
}

// ---------------------------------------------------------------- skin

// Distance from the middle of the face patch. 1 is roughly where it ends.
float skin_distance(vec2 p) {
    vec2 e = abs((p - vec2(-0.03, 0.0)) / vec2(0.555, 0.327));
    return pow(pow(e.x, 2.4) + pow(e.y, 2.1), 1.0 / 2.25);
}

float upper_skin(vec2 p, float above, float arch, float open, float dist, float ragged, float grain) {
    float edge = 1.0 - fade(0.86, 1.04, dist + ragged * 0.24 + (grain - 0.5) * 0.12);
    edge *= fade(0.555, 0.52, abs(p.x + 0.022) + ragged * 0.05);

    // Black band right above the eye. It goes away when the lid closes.
    float band = mix(0.006, 0.066 + 0.030 * demon, fade(0.25, 1.0, open)) * (0.35 + 0.65 * arch);
    float lit = fade(band, band + 0.012, above);

    // Hairs lean outwards, more of them on the right.
    float lean = (p.y - 0.2) * (0.25 + p.x * 1.2);
    float hair = noise(vec2((p.x - lean) * 85.0, p.y * 13.0));
    float amount = fade(-0.12, 0.45, p.x) * 0.55 + 0.30;
    float gaps = fade(0.58, 0.78, hair + (dist - 0.78) * 0.9) * amount;
    gaps *= (1.0 - glow * 0.75) * fade(0.3, 1.0, open) * 1.5;

    float light = (0.47 + 0.10 * glow - 0.10 * demon) * edge * lit * (1.0 - clamp(gaps, 0.0, 1.0));
    light *= 1.0 - 0.22 * demon * fade(0.05, 0.2, above + ragged * 0.25);

    float crease = 1.0 - fade(0.0, 0.05, abs(above - band - 0.02));
    light += 0.10 * crease * lit * edge * fade(0.4, 0.8, noise(p * vec2(14.0, 30.0)));

    // Orange shine on the lid while it's shut.
    vec2 shine = (p - vec2(-0.10, 0.10)) / vec2(0.24, 0.13);
    light += (1.0 - open) * 0.30 * exp(-dot(shine, shine)) * edge * lit;

    // The line where the lids meet.
    if (open < 0.2)
        light *= 1.0 - 0.75 * fade(0.006, 0.001, abs(above - 0.007));
    return light;
}

float lower_skin(vec2 p, float below, float open, float dist, float ragged, float grain) {
    float thickness = 0.082 + 0.045 * demon;
    float rim = 1.0 - fade(thickness * 0.55, thickness, below + ragged * 0.07);
    rim *= (0.50 + 0.05 * glow) * fade(1.12, 0.9, dist * 0.93);

    float notch = 1.0 - fade(0.045, 0.0, abs(p.x + 0.065 + ragged * 0.05)) * fade(-0.20, -0.28, p.y);

    float patches = fade(0.40, 0.60, clouds(p * vec2(7.5, 16.0) + vec2(11.3, 2.0)));
    patches *= fade(1.04, 0.86, dist + ragged * 0.2) * notch * 0.30;

    // Glowing or blinking lights up the whole area.
    float whole = fade(1.03, 0.82, dist + ragged * 0.34) * notch;
    whole *= 0.14 * demon + 0.50 * fade(0.0, 0.55, glow) + 0.24 * (1.0 - open);

    float light = max(rim, max(patches, whole));
    light *= fade(0.575, 0.53, abs(p.x + 0.02) + ragged * 0.05);

    // Dark wet line along the lid, only near the corners.
    float corners = max(fade(0.16, 0.3, p.x), fade(-0.36, -0.5, p.x) * 0.9);
    float line = fade(0.010, 0.003, abs(below - 0.006)) * corners * step(0.3, grain + 0.25);
    return light * (1.0 - line);
}

// ---------------------------------------------------------------- eyeball

float eye_white(vec2 p, float corner, float above, float below, float grain) {
    float shade = fade(0.03, 0.21, corner);
    shade *= fade(-0.005, 0.075, 0.01 - above);
    shade *= fade(-0.01, 0.05, 0.012 - below);

    // Veins are the thin lines where warped noise crosses a value.
    // They slide a bit with the gaze so the ball looks round.
    vec2 w = (p - gaze * 0.35) * vec2(5.2, 8.5) + 7.3;
    w += 1.5 * vec2(clouds(w * 0.7), clouds(w * 0.7 + 9.1));
    float vein = 1.0 - fade(0.0, 0.075, abs(clouds(w) - 0.47));

    float light = 0.44 + 0.50 * shade;
    light -= vein * 0.34 * fade(0.2, 0.8, shade);
    light -= 0.22 * fade(0.50, 0.28, clouds(w * 0.55 + 4.0)) * shade;
    light += 0.05 * (grain - 0.5);

    if (demon > 0.02) {
        // Blood pools on the side away from the iris.
        float blood = fade(0.40, 0.43, abs(p.x - gaze.x) + (clouds(p * 9.0 + 2.0) - 0.5) * 0.45 - 0.03);
        light = mix(light, 0.255, blood * fade(0.1, 0.8, demon) * step(0.10, corner + 0.05));
    }
    return light;
}

// Below 1 is inside the pupil. Goes from a circle to a slit.
float pupil_distance(vec2 q) {
    float slit = fade(0.05, 0.95, demon);
    q.x += q.y * 0.10 * slit;
    float width = mix(pupil, 0.021, slit);
    float height = mix(pupil, 0.112, slit);

    float y = q.y / height;
    float circle = length(q / vec2(width, height));
    float cat = abs(q.x) / max(width * (1.0 - y * y), 0.0001) + step(1.0, abs(y)) * 9.0;
    return mix(circle, cat, slit);
}

float iris(vec2 q, float radius, float above, float grain) {
    float r = length(q);
    float angle = atan(q.y, q.x);
    float ring = (r - pupil) / max(radius - pupil, 0.01);   // 0 at the pupil, 1 at the rim

    // Dark spokes growing in from the rim.
    float jagged = noise(vec2(angle * 17.0 + 90.0, 1.5)) * 0.6
                 + noise(vec2(angle * 33.0 + 130.0, r * 9.0)) * 0.4;
    float reach = ring + 0.30 * (noise(vec2(angle * 20.0, 8.0)) - 0.35);
    float spokes = fade(0.48, 0.58, jagged) * fade(0.24, 0.5, reach);
    spokes *= 1.0 + 0.3 * fade(0.02, 0.2, q.y);
    spokes *= 1.0 - 0.88 * fade(0.35, 1.0, glow);
    spokes *= 1.0 - fade(0.05, 0.3, demon);

    float light = (0.52 + 0.04 * grain) * (1.0 - clamp(spokes, 0.0, 1.0));
    light += glow * 0.16 * fade(0.62, 0.8, ring) * fade(0.93, 0.8, ring)
           * fade(0.65, 0.85, noise(vec2(angle * 5.0, 2.0)));
    light *= 1.0 - 0.7 * fade(radius - 0.010, radius, r) * (1.0 - demon) * (1.0 - glow * 0.6);

    // Shadow of the upper lid.
    if (-above < 0.028 * (1.0 - 0.6 * demon))
        light *= fade(0.0, 0.03, -above - 0.035 * jagged * (1.0 - demon) + 0.006);

    if (pupil_distance(q) < 1.0) {
        light = 0.0;
        if (glow > 0.25 && demon < 0.5) {
            float ember = r / (0.090 * pupil / 0.133 * glow + 0.0001);
            light = 0.33 * fade(1.05, 0.75, ember + (grain - 0.5) * 0.35);
        }
    }
    return light;
}

float eyeball(vec2 p, float corner, float above, float below, float grain) {
    float light = eye_white(p, corner, above, below, grain);

    vec2 q = p - gaze;
    q.x /= 1.0 - 0.10 * abs(gaze.x) / 0.18 * (1.0 - demon);   // narrower when looking sideways
    float r = length(q);
    float radius = 0.252 - 0.012 * demon + 0.006 * glow;

    light *= 1.0 - 0.45 * fade(radius + 0.03, radius, r) * (1.0 - 0.75 * demon);
    if (r < radius)
        light = iris(q, radius, above, grain);

    // Window reflection. Moves less than the iris, like a real one.
    vec2 window = p - (gaze * vec2(0.46, 0.25) + vec2(-0.108, 0.088));
    window.x -= window.y * 0.10;
    if (abs(window.x) < 0.050 && abs(window.y) < 0.037) {
        float glass = step(0.0035, abs(window.x)) * step(0.0052, abs(window.y));
        float shine = 0.80 + 0.16 * fade(0.03, -0.03, window.y) + 0.10 * fade(-0.04, 0.05, window.x);
        light = mix(0.62, shine, glass) - 0.10 * demon;
        if (r >= pupil && r <= radius) light -= 0.16 * glow;
    }

    // Small second reflection on the other side.
    vec2 dot_position = gaze * 0.5 + vec2(0.128, 0.040);
    if (length((p - dot_position) * vec2(1.0, 0.95)) < 0.0105)
        light = max(light, 0.5);
    return light;
}

// ---------------------------------------------------------------- glitches

// Shifts whole rows sideways.
float torn_rows(float row) {
    if (demon <= 0.3) return 0.0;

    float tick = floor(time * 14.0);
    float band = floor(row / 5.0);
    float shift = (rand(vec2(row, floor(time * 20.0))) - 0.5) * 0.006;

    bool burst = rand(floor(time * 3.0) + 3.0) >= 0.62;
    if (burst && rand(vec2(band, floor(time * 9.0))) > 0.86)
        shift += (rand(vec2(band + 9.0, tick)) - 0.5) * 0.13;
    if (rand(vec2(row, tick)) > 0.965)
        shift += (rand(vec2(row + 4.0, tick)) - 0.5) * 0.10;
    return shift * demon;
}

void sparks(vec2 cell, float dist, inout vec3 color, inout float light) {
    float ring = fade(0.62, 0.85, dist) * fade(1.62, 0.95, dist);

    // Two layers. Each box of cells holds at most one spark.
    for (int layer = 0; layer < 2; layer++) {
        float seed = float(layer) * 31.0;
        vec2 box_size = vec2(9.0, 7.0) - float(layer) * 2.0;
        vec2 moved = cell - vec2(0.0, time * (3.0 + 5.0 * float(layer)));
        vec2 box = floor(moved / box_size);

        float life = floor(time * (1.4 + rand(box + seed)) + rand(box + seed + 2.0) * 9.0);
        vec2 spot = floor(vec2(rand(box + life + seed), rand(box + life + seed + 5.0)) * box_size);

        bool here = floor(mod(moved, box_size)) == spot;
        bool alive = rand(box + seed + life * 0.37) < 0.42 * demon * ring;
        if (here && alive && light < 0.12) {
            light = 0.24 + 0.2 * rand(box + 7.0);
            color = mix(vec3(0.60, 0.22, 0.24), vec3(0.95, 0.12, 0.10), rand(box + 3.0));
        }
    }
}

void streaks(vec2 p, float row, inout vec3 color, inout float light) {
    float tick = floor(time * 14.0);
    if (demon <= 0.6 || rand(vec2(row + 2.0, tick)) <= 0.982) return;

    float center = (rand(vec2(row, tick + 1.0)) - 0.5) * 1.4;
    if (abs(p.x - center) < 0.09 && light < 0.42) {
        light = 0.40;
        color = vec3(0.85, 0.10, 0.07);
    }
}

// TV static, three rows tall, jumps around.
void static_bar(vec2 p, vec2 cell, inout vec3 color, inout float light) {
    float tick = floor(time * 7.0);
    if (demon <= 0.8 || rand(tick + 0.5) <= 0.70) return;

    float bottom = floor((0.12 + 0.72 * rand(tick + 8.0)) * grid.y);
    if (cell.y < bottom || cell.y >= bottom + 3.0) return;

    float n = rand(cell + floor(time * 14.0) * 3.1);
    vec3 middle = mix(vec3(0.70, 0.85, 0.35), vec3(0.95, 0.85, 0.45), n);
    light = 0.25 + 0.7 * n;
    color = mix(vec3(0.52, 0.50, 0.46), middle, fade(0.55, 0.1, abs(p.x)) * 0.7);
}

// ----------------------------------------------------------------

void main() {
    vec2 cell = floor(gl_FragCoord.xy);
    vec2 p = (gl_FragCoord.xy / grid - 0.5) * vec2(aspect, 1.0);
    p.x += torn_rows(cell.y);

    // Where the lids are at this x.
    float across = (p.x - LEFT.x) / (RIGHT.x - LEFT.x);
    float u = clamp(across, 0.0, 1.0);
    float bump = 4.0 * u * (1.0 - u);
    float arch = pow(bump, 0.72);
    float middle = mix(LEFT.y, RIGHT.y, u);

    float open = clamp(lid, 0.0, 1.12);
    float bottom = middle - (0.152 + 0.018 * demon) * pow(bump, 0.85) * (1.0 - 0.12 * (u - 0.5));
    float top_open = middle + (0.178 + 0.045 * demon) * arch * (1.0 + 0.22 * (0.5 - u));
    float top = mix(bottom + 0.004, top_open, open) + max(gaze.y, 0.0) * 0.12 * arch * open;

    float above = p.y - top;
    float below = bottom - p.y;
    bool between_corners = p.x >= LEFT.x && p.x <= RIGHT.x;

    float dist = skin_distance(p);
    float ragged = clouds(p * vec2(9.0, 13.0) + 3.0) - 0.5;
    float grain = noise(p * vec2(120.0, 60.0));

    float light;
    if (between_corners && above < 0.0 && below < 0.0) {
        light = eyeball(p, min(u, 1.0 - u), above, below, grain);
    } else {
        float corner_line = mix(LEFT.y, RIGHT.y, clamp(across, -0.1, 1.1));
        if (p.y > corner_line - 0.004 || (above >= 0.0 && between_corners))
            light = upper_skin(p, above, arch, open, dist, ragged, grain);
        else
            light = lower_skin(p, below, open, dist, ragged, grain);
        light *= 0.90 + 0.2 * grain;

        // Loose bits just past the edge.
        if (dist > 1.02)
            light += step(0.93, noise(p * vec2(26.0, 75.0))) * fade(1.28, 1.02, dist)
                   * 0.17 * fade(0.35, 0.6, clouds(p * 4.0));
    }

    vec3 color = palette(light);
    // Bright parts turn a bit pink and washed out in demon mode.
    vec3 washed = dot(color, vec3(0.45, 0.35, 0.20)) * vec3(1.35, 1.02, 0.95);
    color = mix(color, washed, 0.22 * demon * fade(0.6, 0.9, light));

    if (demon > 0.05) {
        sparks(cell, dist, color, light);
        streaks(p, cell.y, color, light);
        static_bar(p, cell, color, light);
    }

    // The little + that the eye follows.
    vec2 pointer_cell = floor((pointer / vec2(aspect, 1.0) + 0.5) * grid);
    vec2 away = abs(cell - pointer_cell);
    if (away.x + away.y < 1.5) {
        light = 0.52;
        color = vec3(1.0, 0.13, 0.08);
    }

    result = vec4(color, clamp(light, 0.0, 1.0));
}
