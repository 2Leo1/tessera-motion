#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D beforeImage;
uniform sampler2D afterImage;
uniform vec2 resolution;
uniform int kind;
uniform float progress;
out vec4 result;

vec4 readX(int x, bool after){
    ivec2 at=ivec2(clamp(x,0,int(resolution.x)-1),int(gl_FragCoord.y));
    return after?texelFetch(afterImage,at,0):texelFetch(beforeImage,at,0);
}
vec4 strip(int x){
    int w=int(resolution.x);
    return x<w?readX(x,false):readX(x-w,true);
}

void main(){
    float w=resolution.x,h=resolution.y,p=progress;
    vec2 pos=vec2(gl_FragCoord.x,h-gl_FragCoord.y);
    float x=pos.x,v=pos.y/h;
    if(kind==3){
        // Move over a single 2W strip. Interpolate across the join itself
        // so the slanted edge has the same subpixel filter as both images.
        float sx=x-.5+w*(p+.72*p*(1.-p)*(v-.5));
        int left=int(floor(sx));
        result=mix(strip(left),strip(left+1),fract(sx));
        return;
    }
    if(kind==4){
        float band=max(1.,.14*w);
        float d=x-((1.30*w+2.*band)*p-band-.30*w*v);
        float k=max(0.,1.-abs(d)/band);
        float bend=band*k*k;
        bool after=d<0.;
        float sx=x+(after?.50:-.50)*bend;
        vec4 r=readX(int(floor(sx+.12*bend)),after);
        vec4 g=readX(int(floor(sx)),after);
        vec4 b=readX(int(floor(sx-.12*bend)),after);
        result=vec4(r.r,g.g,b.b,max(r.a,max(g.a,b.a)));
        return;
    }
    ivec2 coord=ivec2(gl_FragCoord.xy);
    vec4 a=texelFetch(beforeImage,coord,0);
    vec4 b=texelFetch(afterImage,coord,0);
    if(kind==5){
        // Integer cell ownership avoids a one-pixel seam on odd sizes.
        ivec2 size=ivec2(resolution),cells=min(size,ivec2(12,8));
        ivec2 tile=((ivec2(pos)+1)*cells-1)/size;
        int left=(tile.x*size.x)/cells.x;
        int right=((tile.x+1)*size.x)/cells.x;
        float center=.5*float(left+right);
        vec2 phase=vec2(tile)/vec2(max(ivec2(1),cells-1));
        float delay=.62*(.64*phase.x+.36*phase.y)+.035*float((tile.x+tile.y)&1);
        float t=clamp((p-delay)/.345,0.,1.);
        if(t<=0.){result=a;return;}
        if(t>=1.){result=b;return;}
        float d=abs(2.*t-1.);
        float k=d*(1.5-.5*d*d);
        if(abs(x-center)>=.5*float(right-left)*k||k<.0001){
            vec4 base=mix(a,b,t);
            result=vec4(.34*base.rgb,base.a);
        }else{
            int from=clamp(int(floor(center+(x-center)/k)),left,right-1);
            vec4 face=readX(from,t>=.5);
            result=vec4((.5+.5*k)*face.rgb,face.a);
        }
        return;
    }
    float mask=p;
    if(kind==1){
        vec2 delta=pos-.5*resolution;
        float radius=.5*length(resolution);
        float feather=max(1.,.026*radius);
        float edge=(radius+2.*feather)*p;
        float start=max(0.,edge-2.*feather);
        mask=1.-smoothstep(start*start,edge*edge,dot(delta,delta));
    }else if(kind==2){
        float bow=.085*(1.-4.*(v-.5)*(v-.5))+.014*sin(12.56637061436*v);
        float feather=max(1.,.012*w);
        float radius=(.5*w+2.*feather)*p-feather+w*4.*p*(1.-p)*(bow-.038);
        mask=1.-smoothstep(radius-feather,radius+feather,abs(x-.5*w));
    }
    result=mix(a,b,mask);
}
