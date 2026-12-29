#version 300 es
precision highp float;
flat in vec4 fromColor;
flat in vec4 toColor;
flat in vec3 metric;
in vec2 local;
uniform vec3 exposure;
layout(location=0) out vec4 paint;
layout(location=1) out vec4 light;
void main() {
    float u = clamp(local.x/max(metric.z,.0001),0.,1.);
    float d = length(local-vec2(metric.z*u,0.));
    float radius = mix(metric.x,metric.y,u);
    vec4 c = mix(fromColor,toColor,u);
    float aa = clamp(.5 + radius - d,0.,1.) - clamp(.5 - radius - d,0.,1.);
    float alpha = clamp(c.a*exposure.x*aa,0.,1.);
    paint = vec4(c.rgb*alpha,alpha);
    float gain = exposure.y + exposure.z*smoothstep(.35,1.,max(max(c.r,c.g),c.b));
    light = vec4(paint.rgb*gain,alpha);
}
