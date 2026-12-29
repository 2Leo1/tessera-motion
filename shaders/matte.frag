#version 300 es
precision highp float;
uniform highp sampler2D beforePaint;
uniform highp sampler2D beforeLight;
uniform highp sampler2D shape;
uniform int pass;
uniform int kind;
uniform float strength;
layout(location=0) out vec4 paint;
layout(location=1) out vec4 light;
void main(){
    if(pass<0){
        paint=vec4(0.);
        light=vec4(0.);
        return;
    }
    ivec2 xy=ivec2(gl_FragCoord.xy);
    vec4 c=texelFetch(beforePaint,xy,0);
    vec4 b=texelFetch(beforeLight,xy,0);
    if(pass==0){
        paint=c;
        light=b;
        return;
    }
    // Premultiplied RGB means transparent white contributes zero luminance.
    vec4 mask=texelFetch(shape,xy,0);
    float amount=kind==1 || kind==3 ? dot(mask.rgb,vec3(.2126,.7152,.0722)) : mask.a;
    float restore=strength*(kind>=2 ? amount : 1.-amount);
    if(pass==1){
        paint=vec4(c.rgb*restore,restore);
        light=vec4(b.rgb*restore,restore);
    }else{
        paint=vec4(0.,0.,0.,c.a*restore);
        light=vec4(0.,0.,0.,b.a*restore);
    }
}
