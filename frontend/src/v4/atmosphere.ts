import * as T from "three";

// The sky and water use the replay clock, including fractional progress through a turn.
// Neither surface requires textures, external maps or a separate render pass.
export function atmosphere(scene: T.Scene) {
  const uniforms = {
    clock: { value: 0 },
    night: { value: 0 },
    rain: { value: 0 },
    wind: { value: 0 },
  };
  const vertexShader = `
    varying vec3 world;
    void main(){
      world=(modelMatrix*vec4(position,1.)).xyz;
      gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
    }`;
  const common = `
    varying vec3 world;
    uniform float clock,night,rain,wind;
    float hash(vec2 p){vec3 n=fract(p.xyx*vec3(.1031,.103,.0973));n+=dot(n,n.yzx+33.33);return fract((n.x+n.y)*n.z);}
    float noise(vec2 p){
      vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
    }
    float dusk(){return sin(3.14159*night);}
    vec3 horizon(){return mix(mix(vec3(.74,.85,.88),vec3(.99,.56,.32),dusk()),vec3(.054,.105,.19),night*night);}
  `;
  const sky = new T.Mesh(
    new T.SphereGeometry(68, 32, 18),
    new T.ShaderMaterial({
      uniforms,
      vertexShader,
      side: T.BackSide,
      depthWrite: false,
      fragmentShader:
        common +
        `
    void main(){
      vec3 d=normalize(world-cameraPosition);
      vec3 sun=normalize(vec3(-.43,.61-.62*night,-.78));
      float halo=max(dot(d,sun),0.);
      vec3 zenith=mix(vec3(.09,.38,.69),vec3(.006,.022,.065),night);
      float elev=max(d.y,0.);
      vec3 sky=mix(horizon(),zenith,smoothstep(0.,.75,elev));
      vec2 p=d.xz/(.18+elev)*2.2+vec2(clock*(.016+wind*.035),0.);
      float clouds=noise(p)*.62+noise(p*2.6)*.25+noise(p*6.5)*.13;
      float cover=smoothstep(.46-.19*rain,.75-.12*rain,clouds);
      vec3 vapour=mix(vec3(.93,.95,.96),vec3(.26,.35,.42),rain);
      sky=mix(sky,vapour*(1.-.91*night),cover*min(1.,elev*9.));
      sky+=vec3(1.,.72,.41)*(pow(halo,24.)*.26+pow(halo,720.)*.65+smoothstep(.99943,.9996,halo))*(1.-rain)*(1.-night);
      gl_FragColor=vec4(sky,1.);
    }`,
    }),
  );
  sky.renderOrder = -5;
  const river = new T.Mesh(
    new T.PlaneGeometry(75, 0.89),
    new T.ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader:
        common +
        `
    void main(){
      vec2 p=world.xz;
      float s=clock*(.57+.17*wind);
      float chop=noise(p*vec2(4.,34.)+vec2(-s,s*.31))-.5;
      float ripples=noise(p*vec2(18.,90.)+vec2(s*.37,s))-.5;
      float shore=smoothstep(.2,.45,abs(p.y-3.55));
      vec3 view=normalize(cameraPosition-world);
      float fresnel=pow(1.-max(view.y,0.),3.);
      float reflection=hash(vec2(floor((p.x+.055*chop)*13.),0.));
      vec3 deep=mix(vec3(.014,.181,.227),vec3(.003,.035,.08),night);
      vec3 water=deep+vec3(.01,.12,.13)*(chop+.45*ripples)*(1.+rain);
      water=mix(water,horizon(),.17+fresnel*.56);
      water*=1.-.32*shore*(.55+reflection);
      float glitter=smoothstep(.23,.56,chop+.43*ripples);
      water+=glitter*mix(vec3(.29,.42,.45),vec3(.95,.44,.19),dusk())*(.62-.54*night);
      water+=vec3(.99,.50,.15)*night*shore*step(.8,reflection)*(.45+chop);
      float bridge=min(abs(p.x-2.04),min(abs(p.x-5.12),abs(p.x-9.15)));
      water*=.7+.3*smoothstep(.06,.22,bridge);
      gl_FragColor=vec4(water,1.);
      #include <colorspace_fragment>
    }`,
    }),
  );
  river.rotation.x = -Math.PI / 2;
  river.position.set(5, -0.119, 3.55);
  scene.add(sky, river);
  return (
    camera: T.Camera,
    time: number,
    night: number,
    rain: number,
    wind: number,
  ) => {
    sky.position.copy(camera.position);
    sky.visible = camera instanceof T.PerspectiveCamera;
    uniforms.clock.value = time;
    uniforms.night.value = night;
    uniforms.rain.value = rain;
    uniforms.wind.value = wind;
    const fog = scene.fog as T.Fog;
    fog.near = sky.visible ? 8 - 4 * rain : 23;
    fog.far = sky.visible ? 28 - 10 * rain : 42;
  };
}
