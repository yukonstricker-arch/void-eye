#version 330
// Takes the tiny eye image (one pixel per character) and draws it as text.

out vec4 color;

uniform sampler2D eye;
uniform sampler2D glyphs;    // all characters in a row, least ink to most ink
uniform float glyph_count;
uniform vec2 resolution;
uniform vec2 grid;
uniform int mode;            // 0 color, 1 mono, 2 blocks, 3 raw
uniform bool use_tint;
uniform vec3 tint;

const float EMPTY = 0.07;    // anything darker than this is a blank space

float text_mask(ivec2 cell, vec2 inside, float light) {
    // Nudge each cell a little so flat areas aren't one repeated letter.
    float nudge = fract(sin(dot(vec2(cell), vec2(12.9898, 78.233))) * 43758.5) - 0.5;
    float index = 0.0;
    if (light >= EMPTY)
        index = clamp(floor(light * (glyph_count - 1.0) + nudge * 2.2), 1.0, glyph_count - 1.0);

    float letter = texture(glyphs, vec2((index + inside.x) / glyph_count, 1.0 - inside.y)).r;

    // Bright cells get filled in behind the letter. The gap at the top and
    // bottom is what gives the scanline look.
    float gap = smoothstep(0.0, 0.14, inside.y) * smoothstep(0.0, 0.16, 1.0 - inside.y);
    float fill = smoothstep(0.22, 0.56, light) * 0.66 * gap * step(EMPTY, light);
    return max(letter * 1.25, fill);
}

void main() {
    vec2 position = gl_FragCoord.xy / resolution * grid;
    ivec2 cell = ivec2(position);
    vec2 inside = fract(position);

    vec4 source = texelFetch(eye, cell, 0);
    float light = source.a;

    vec3 ink = source.rgb;
    if (use_tint) ink = tint * (0.35 + 0.85 * light);
    if (mode == 1) ink = vec3(0.93, 0.89, 0.80) * (0.3 + 0.8 * light);

    float mask;
    if (mode == 3)
        mask = step(EMPTY, light);
    else if (mode == 2)
        mask = step(EMPTY, light) * step(0.10, inside.x) * step(0.10, inside.y);
    else
        mask = text_mask(cell, inside, light);

    // Cheap bloom: a bit of light from the cells around this one.
    vec3 glow = vec3(0.0);
    for (int y = -2; y <= 2; y++) {
        for (int x = -3; x <= 3; x++) {
            ivec2 neighbour = clamp(cell + ivec2(x, y), ivec2(0), ivec2(grid) - 1);
            vec4 n = texelFetch(eye, neighbour, 0);
            glow += n.rgb * n.a;
        }
    }
    glow /= 35.0;
    if (use_tint || mode == 1) glow = vec3(dot(glow, vec3(0.33))) * tint;

    vec3 background = vec3(0.022, 0.018, 0.018);
    color = vec4(background + ink * min(mask, 1.12) + glow * 0.13, 1.0);
}
