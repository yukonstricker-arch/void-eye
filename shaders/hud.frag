#version 330

out vec4 color;

uniform sampler2D hud;
uniform vec2 resolution;

void main() {
    vec2 uv = gl_FragCoord.xy / resolution;
    color = texture(hud, vec2(uv.x, 1.0 - uv.y));  // pygame images are upside down in GL
}
