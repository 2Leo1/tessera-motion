#version 300 es
precision highp float;
precision highp int;
in vec4 color;
in vec2 st;
flat in float index;
layout(location=0) out vec4 paint;
layout(location=1) out vec4 light;
uniform vec3 exposure;
uniform vec3 iResolution;
uniform float iTime;
uniform float iTimeDelta;
uniform int iFrame;
uniform vec4 iMouse;
uniform vec4 iAudio;
uniform vec4 iKnobs;
uniform float iProgress;
uniform float iBeat;
uniform float iCue;
uniform vec3 iColor;
uniform vec3 iColor2;
uniform sampler2D iChannel0;
uniform sampler2D iChannel1;
uniform vec3 iChannelResolution[2];
uniform vec2 iViewport;
uniform float iFrameRate;

#line 1
#include "mainImage"
#line 10001
void main() {
    vec4 imageColor = vec4(0.);
    mainImage(imageColor,vec2(st.x,1.-st.y)*iResolution.xy);
    float alpha = clamp(imageColor.a*color.a*exposure.x,0.,1.);
    if (alpha < .001) discard;
    vec3 rgb = clamp(imageColor.rgb,0.,1.);
    paint = vec4(rgb*alpha,alpha);
    float gain = exposure.y + exposure.z*smoothstep(.35,1.,max(max(rgb.r,rgb.g),rgb.b));
    light = vec4(paint.rgb*gain,alpha);
}
