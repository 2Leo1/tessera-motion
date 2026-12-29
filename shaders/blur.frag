#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D source;
uniform vec2 stepSize;
uniform int downsample;
out vec4 result;
void main() {
    if (downsample == 1) {
        vec2 step2 = vec2(stepSize.x, -stepSize.y);
        result = .25 * (texture(source, uv + stepSize) + texture(source, uv - stepSize)
                       +texture(source, uv + step2) + texture(source, uv - step2));
    } else {
        vec2 p = stepSize * 1.3846154;
        vec2 q = stepSize * 3.2307692;
        result = .227027*texture(source,uv)
               + .316216*(texture(source,uv+p)+texture(source,uv-p))
               + .070270*(texture(source,uv+q)+texture(source,uv-q));
    }
}
